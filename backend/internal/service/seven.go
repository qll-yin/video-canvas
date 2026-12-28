package service

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"golang.org/x/crypto/bcrypt"

	"video-canvas/internal/model"
	"video-canvas/internal/pkg/errcode"
	"video-canvas/internal/pkg/outbound"
	"video-canvas/internal/repository"
)

// SevenStore 封装绑定及订单持久化。
type SevenStore interface {
	// WithTx 串行化同一用户的绑定和兑换。
	WithTx(context.Context, func(repository.SevenTx) error) error
	// Recent 返回用户最近五笔兑换。
	Recent(context.Context, uint64) ([]model.SevenOrder, error)
	// Due 返回待补单与需评估自动兑换的用户。
	Due(context.Context, int64) ([]model.SevenOrder, []uint64, error)
	// Delay 推迟失败订单的下次尝试。
	Delay(context.Context, uint64, string, int64) error
}

// SevenConfig 保存站点和计价配置，服务密钥仅后端可用。
type SevenConfig struct {
	Origin      string `json:"origin"`
	Secret      string `json:"-"`
	UnitCost    int    `json:"unit_cost"`
	UnitCredits int    `json:"unit_credits"`
	Label       string `json:"label"`
}

// SevenService 协调 7Code 登录、余额支付与积分入账。
type SevenService struct {
	Config   SevenConfig
	Store    SevenStore
	Users    *UserService
	Client   *http.Client
	dynamic  bool
	revision int
	cipher   *aiSecretCipher
}

// NewSevenService 仅在显式配置完整站点时开启。禁止重定向到其他主机携带凭据。
func NewSevenService(cfg SevenConfig, store SevenStore, users *UserService) *SevenService {
	cfg.Origin = strings.TrimSuffix(cfg.Origin, "/")
	u, err := url.Parse(cfg.Origin)
	if err != nil || u.Scheme != "https" || u.Host == "" || cfg.Origin != "https://"+u.Host || len(cfg.Secret) < 32 || cfg.UnitCost < 1 || cfg.UnitCost > 1000000000 || cfg.UnitCredits < 1 || cfg.UnitCredits > 1000000 || cfg.Label == "" {
		return nil
	}
	return &SevenService{Config: cfg, Store: store, Users: users, Client: outbound.Client("seven.gateway", &http.Client{Timeout: 8 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }})}
}

type sevenReply struct {
	Success bool      `json:"success"`
	Data    sevenData `json:"data"`
}

type sevenData struct {
	Username    string `json:"username"`
	DisplayName string `json:"display_name"`
	Subject     int    `json:"subject"`
	Grant       string `json:"grant"`
	Status      string `json:"status"`
	Quota       int64  `json:"quota"`
	Payments    bool   `json:"payments"`
}

var sevenUnavailable = errcode.New(59001, "7Code 暂时不可用，请稍后重试", http.StatusBadGateway)
var sevenDenied = errcode.New(59002, "请重新通过 7Code 验证身份", http.StatusForbidden)
var sevenConflict = errcode.New(59003, "此账号已有绑定，无法重复绑定或更换账号", http.StatusConflict)
var sevenBusy = errcode.New(59004, "兑换处理中，请稍后查看兑换记录", http.StatusConflict)

// call 只信任配置的网关；非成功结果不能被当作确定的扣款失败。
func (s *SevenService) call(ctx context.Context, operation string, params any) (sevenReply, error) {
	var reply sevenReply
	body, err := json.Marshal(params)
	if err != nil {
		return reply, err
	}
	req, err := http.NewRequestWithContext(outbound.WithPrivateURL(ctx), http.MethodPost, s.Config.Origin+"/api/canvas/backend/"+operation, bytes.NewReader(body))
	if err != nil {
		return reply, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+s.Config.Secret)
	res, err := s.Client.Do(req)
	if err != nil {
		return reply, sevenUnavailable
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusForbidden {
		return reply, sevenDenied
	}
	if res.StatusCode != http.StatusOK || json.NewDecoder(io.LimitReader(res.Body, 16384)).Decode(&reply) != nil || !reply.Success {
		return reply, sevenUnavailable
	}
	return reply, nil
}

// SevenSession 返回登录结果及短效兑换凭据。
type SevenSession struct {
	Login *model.LoginView `json:"login,omitempty"`
	Proof string           `json:"proof"`
}

func sevenRandom(n int) string {
	b := make([]byte, n)
	rand.Read(b)
	return hex.EncodeToString(b)
}

func sevenDigest(str string) string {
	sum := sha256.Sum256([]byte(str))
	return hex.EncodeToString(sum[:])
}

// Authenticate 以签发站点和不可变用户 ID 唯一绑定。已有本地用户需在登录状态下另验密码。
func (s *SevenService) Authenticate(ctx context.Context, id uint64, in model.SevenAuth, meta ClientMeta) (*SevenSession, error) {
	// 1. 授权码只能由原浏览器持有的 verifier 兑换，绝不转发本地密码。
	reply, err := s.call(ctx, "exchange", map[string]string{"code": in.Code, "verifier": in.Verifier})
	if err != nil {
		return nil, err
	}
	d := reply.Data
	if d.Subject <= 0 || len(d.Grant) != 43 {
		return nil, sevenDenied
	}
	initial, err := s.Users.Policy.InitialCredits(ctx)
	if err != nil {
		return nil, err
	}
	// 2. 先检查绑定，再决定是否新建普通账号。绝不按用户名或邮箱合并。
	session := &SevenSession{Proof: sevenRandom(32)}
	var user *model.User
	err = s.Store.WithTx(ctx, func(tx repository.SevenTx) error {
		if e := s.checkConnection(ctx, tx); e != nil {
			return e
		}
		var e error
		user, e = s.identify(ctx, tx, id, in.Password, initial, d, session.Proof)
		return e
	})
	if err != nil {
		return nil, err
	}
	if id == 0 {
		session.Login, err = s.Users.IssueToken(user)
		if err == nil {
			s.Users.logLogin(ctx, user.ID, model.LoginKindLogin, model.LoginResultOK, meta)
		}
	}
	return session, err
}

// identify 仅更新已验证身份的授权凭据，重新授权后必须手动开启新的自动兑换规则。
func (s *SevenService) identify(ctx context.Context, tx repository.SevenTx, id uint64, password string, initial int, d sevenData, proof string) (*model.User, error) {
	var user *model.User
	link, e := tx.LockIdentity(ctx, s.Config.Origin, d.Subject)
	create := errors.Is(e, repository.ErrNotFound)
	if e != nil && !create {
		return nil, e
	}
	if create {
		user, e = s.newIdentity(ctx, tx, id, password, initial, d)
		if e != nil {
			return nil, e
		}
		link = &model.SevenLink{UserID: user.ID, Issuer: s.Config.Origin, Subject: d.Subject}
	} else {
		if id != 0 && link.UserID != id {
			return nil, sevenConflict
		}
		user, e = tx.User(ctx, link.UserID)
		if e != nil {
			return nil, e
		}
	}
	if user.Status != model.UserStatusActive {
		return nil, errcode.ErrAccountDisabled
	}
	if link.GrantRef != d.Grant {
		link.SevenPolicy = model.SevenPolicy{}
	}
	link.GrantRef = d.Grant
	link.ProofHash = sevenDigest(proof)
	link.ProofUntil = time.Now().Add(15 * time.Minute).Unix()
	return user, tx.StoreLink(ctx, link, create)
}

// newIdentity 禁止覆盖已有绑定、绑定管理账号或抢占首个管理员的初始化流程。
func (s *SevenService) newIdentity(ctx context.Context, tx repository.SevenTx, id uint64, password string, initial int, d sevenData) (*model.User, error) {
	if id != 0 {
		if _, err := tx.LockLink(ctx, id); err == nil {
			return nil, sevenConflict
		} else if !errors.Is(err, repository.ErrNotFound) {
			return nil, err
		}
		user, err := tx.User(ctx, id)
		if err != nil {
			return nil, err
		}
		if user.Role != model.RoleUser || bcrypt.CompareHashAndPassword([]byte(user.Password), []byte(password)) != nil {
			return nil, errcode.ErrInvalidCredential
		}
		return user, tx.Ensure(ctx, id, initial)
	}
	if ok, err := tx.Initialized(ctx); err != nil {
		return nil, err
	} else if !ok {
		return nil, errcode.ErrForbidden.WithMsg("请先在画布初始化管理员账号")
	}
	name, err := sevenUsername(ctx, tx, d)
	if err != nil {
		return nil, err
	}
	nick := strings.TrimSpace(d.DisplayName)
	if utf8.RuneCountInString(nick) > maxNicknameRunes || strings.IndexFunc(nick, unicode.IsControl) >= 0 {
		nick = ""
	}
	u := &model.User{Username: name, Nickname: nick, Password: "!", Role: model.RoleUser, Status: model.UserStatusActive}
	return u, tx.CreateUser(ctx, u, initial)
}

// sevenUsername 只用于新账号，不用名称认领旧账号。兼容旧版网关没有用户名的响应。
func sevenUsername(ctx context.Context, tx repository.SevenTx, d sevenData) (string, error) {
	name := strings.TrimSpace(d.Username)
	id := strconv.Itoa(d.Subject)
	if name == "" || strings.Contains(name, "@") || strings.IndexFunc(name, unicode.IsControl) >= 0 {
		name = "7code_" + id
	}
	if utf8.RuneCountInString(name) < 3 {
		name += "_" + id
	}
	chars := []rune(name)
	suffix := "_" + id
	for _, candidate := range []string{
		string(chars[:min(len(chars), 64)]),
		string(chars[:min(len(chars), 64-len(suffix))]) + suffix,
	} {
		exists, err := tx.UsernameExists(ctx, candidate)
		if err != nil {
			return "", err
		}
		if !exists {
			return candidate, nil
		}
	}
	return string(chars[:min(len(chars), 51)]) + "_" + sevenRandom(6), nil
}
