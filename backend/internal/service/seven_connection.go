package service

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"golang.org/x/crypto/bcrypt"

	"video-canvas/internal/model"
	"video-canvas/internal/pkg/errcode"
	"video-canvas/internal/pkg/outbound"
	"video-canvas/internal/provider/netguard"
	"video-canvas/internal/repository"
)

// SevenOrigin 只允许精确的 HTTPS 域名，可带端口，不接受任意路径或用户信息。
func SevenOrigin(raw string) string {
	raw = strings.TrimSuffix(strings.ToLower(strings.TrimSpace(raw)), "/")
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || raw != "https://"+u.Host || len(u.Hostname()) > 253 || !sevenHost.MatchString(u.Hostname()) || strings.HasSuffix(u.Hostname(), ".localhost") {
		return ""
	}
	if u.Host != u.Hostname() {
		port, e := strconv.Atoi(u.Port())
		if e != nil || port < 1 || port > 65535 || strconv.Itoa(port) != u.Port() {
			return ""
		}
		if port == 443 {
			return "https://" + u.Hostname()
		}
	}
	return raw
}

var sevenHost = regexp.MustCompile(`^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$`)

type sevenConnection struct {
	Origin     string `json:"origin"`
	Enabled    bool   `json:"enabled"`
	Revision   int    `json:"revision"`
	Ciphertext []byte `json:"ciphertext,omitempty"`
	Nonce      []byte `json:"nonce,omitempty"`
}

// NewSevenDeployment 允许先启动服务再从后台接入，数据库没有配置时沿用部署参数。
func NewSevenDeployment(cfg SevenConfig, store SevenStore, users *UserService, key string) *SevenService {
	cfg.Origin = SevenOrigin(cfg.Origin)
	if cfg.UnitCost == 0 && cfg.UnitCredits == 0 && cfg.Label == "" {
		cfg.UnitCost = 500000
		cfg.UnitCredits = 100
		cfg.Label = "USD"
	}
	guard := &netguard.Config{}
	guard.ApplyDefaults()
	client := outbound.Client("seven.gateway", &http.Client{Transport: netguard.NewTransport(guard), Timeout: 8 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }})
	return &SevenService{Config: cfg, Store: store, Users: users, Client: client, dynamic: true, cipher: newAISecretCipher(key)}
}

func (s *SevenService) readConnection(ctx context.Context, tx repository.SevenTx, write bool) (sevenConnection, error) {
	var c sevenConnection
	raw, err := tx.ReadConnection(ctx, write)
	if err != nil {
		return c, err
	}
	if raw == "" {
		c.Origin = s.Config.Origin
		c.Enabled = c.Origin != "" && len(s.Config.Secret) >= 32 && s.validUnit()
	} else if json.Unmarshal([]byte(raw), &c) != nil || c.Revision < 1 || SevenOrigin(c.Origin) != c.Origin {
		return c, sevenUnavailable
	}
	return c, nil
}

func (s *SevenService) validUnit() bool {
	return s.Config.UnitCost >= 1 && s.Config.UnitCost <= 1_000_000_000 && s.Config.UnitCredits >= 1 && s.Config.UnitCredits <= 1_000_000 && s.Config.Label != ""
}

func (s *SevenService) connectionView(c sevenConnection) model.SevenConnectionView {
	env := c.Origin != "" && c.Origin == s.Config.Origin && len(s.Config.Secret) >= 32
	return model.SevenConnectionView{Origin: c.Origin, Enabled: c.Enabled, Revision: c.Revision, HasSecret: len(c.Ciphertext) > 0 || env, CanStoreSecret: s.cipher != nil}
}

func (s *SevenService) loadConnection(ctx context.Context) (sevenConnection, error) {
	var c sevenConnection
	err := s.Store.WithTx(ctx, func(tx repository.SevenTx) error {
		var e error
		c, e = s.readConnection(ctx, tx, false)
		return e
	})
	return c, err
}

// Connection 仅展示配置状态，损坏或更换主密钥时也允许管理员更新凭证。
func (s *SevenService) Connection(ctx context.Context) (model.SevenConnectionView, error) {
	c, err := s.loadConnection(ctx)
	return s.connectionView(c), err
}

// Active 取得当前操作的不可变快照。停用后不接受登录、绑定和新兑换。
func (s *SevenService) Active(ctx context.Context) (*SevenService, error) {
	if s == nil || !s.dynamic {
		return s, nil
	}
	c, err := s.loadConnection(ctx)
	if err != nil || !c.Enabled {
		return nil, err
	}
	if !s.validUnit() || c.Origin == "" || !s.connectionView(c).HasSecret {
		return nil, sevenUnavailable
	}
	snapshot := *s
	snapshot.Config.Origin = c.Origin
	snapshot.revision = c.Revision
	if len(c.Ciphertext) > 0 {
		if s.cipher == nil {
			return nil, sevenUnavailable
		}
		secret, e := s.cipher.open("seven:"+c.Origin, c.Ciphertext, c.Nonce)
		if e != nil || len(secret) < 32 {
			return nil, sevenUnavailable
		}
		snapshot.Config.Secret = secret
	}
	return &snapshot, nil
}

// checkConnection 拒绝在变更或停用后用旧快照创建绑定和订单。
func (s *SevenService) checkConnection(ctx context.Context, tx repository.SevenTx) error {
	if !s.dynamic {
		return nil
	}
	c, err := s.readConnection(ctx, tx, false)
	if err != nil {
		return err
	}
	if !c.Enabled || c.Revision != s.revision || c.Origin != s.Config.Origin {
		return sevenDenied
	}
	return nil
}

// SaveConnection 要求当前超级管理员再次验证本人密码。审计仅保存不含密钥的字段。
func (s *SevenService) SaveConnection(ctx context.Context, actor uint64, in model.SevenConnectionInput) (model.SevenConnectionView, error) {
	var view model.SevenConnectionView
	origin := SevenOrigin(in.Origin)
	if origin == "" && (in.Enabled || in.Origin != "") || in.Secret != "" && (len(in.Secret) < 32 || len(in.Secret) > 256 || strings.TrimSpace(in.Secret) != in.Secret || strings.ContainsAny(in.Secret, "\r\n")) {
		return view, errcode.ErrInvalidParams.WithMsg("请填写有效的 HTTPS 站点和至少 32 位的服务密钥")
	}
	u, err := s.Users.Repo.GetByID(ctx, actor)
	if err != nil {
		return view, err
	}
	if u.Role != model.RoleSuperAdmin || u.Status != model.UserStatusActive || bcrypt.CompareHashAndPassword([]byte(u.Password), []byte(in.Password)) != nil {
		return view, errcode.ErrInvalidParams.WithMsg("请核对当前超级管理员密码")
	}
	err = s.Store.WithTx(ctx, func(tx repository.SevenTx) error {
		c, e := s.readConnection(ctx, tx, true)
		if e != nil {
			return e
		}
		if in.Revision != c.Revision {
			return errcode.ErrInvalidParams.WithMsg("接入配置已更新，请刷新")
		}
		reset := origin != c.Origin || in.Secret != "" || !in.Enabled
		if e = checkSevenSiteChange(ctx, tx, c.Origin, origin, in.Secret); e != nil {
			return e
		}
		c.Origin, c.Enabled, c.Revision = origin, in.Enabled, c.Revision+1
		if e = s.applySecret(&c, in.Secret); e != nil {
			return e
		}
		view = s.connectionView(c)
		return persistSevenConnection(ctx, tx, actor, c, reset, view)
	})
	return view, err
}

// checkSevenSiteChange 避免把旧站点的密钥或订单转发给另一站点。
func checkSevenSiteChange(ctx context.Context, tx repository.SevenTx, previous, next, secret string) error {
	if previous == next {
		return nil
	}
	if secret == "" {
		return errcode.ErrInvalidParams.WithMsg("更换站点时请提供该站点的服务密钥")
	}
	pending, err := tx.HasPending(ctx)
	if err != nil {
		return err
	}
	if pending {
		return sevenBusy
	}
	return nil
}

func persistSevenConnection(ctx context.Context, tx repository.SevenTx, actor uint64, c sevenConnection, reset bool, view model.SevenConnectionView) error {
	raw, err := json.Marshal(c)
	if err != nil {
		return err
	}
	detail, err := json.Marshal(view)
	if err != nil {
		return err
	}
	return tx.SaveConnection(ctx, actor, string(raw), reset, detail)
}

func (s *SevenService) applySecret(c *sevenConnection, secret string) error {
	if secret != "" {
		if s.cipher == nil {
			return errcode.ErrInvalidParams.WithMsg("请先配置画布主密钥 APP_AI_SECRET_KEY")
		}
		var err error
		c.Ciphertext, c.Nonce, err = s.cipher.seal("seven:"+c.Origin, secret)
		if err != nil {
			return sevenUnavailable
		}
	}
	if c.Enabled && (!s.connectionView(*c).HasSecret || !s.validUnit()) {
		return errcode.ErrInvalidParams.WithMsg("请先配置服务密钥和完整的兑换单位")
	}
	return nil
}
