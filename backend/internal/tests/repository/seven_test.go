package repository_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"

	"video-canvas/internal/model"
	"video-canvas/internal/pkg/errcode"
	"video-canvas/internal/repository"
	"video-canvas/internal/service"
)

type sevenPolicy struct{}

func (sevenPolicy) InitialCredits(context.Context) (int, error)   { return 0, nil }
func (sevenPolicy) RegisterEnabled(context.Context) (bool, error) { return true, nil }

func setupSeven(t *testing.T, failFirst bool) (*gorm.DB, *service.SevenService, uint64, string) {
	t.Helper()
	db := isolatedDB(t, &model.User{}, &model.UserLoginLog{}, &model.SystemSetting{}, &model.AdminAuditLog{}, &model.SevenLink{}, &model.SevenOrder{}, &model.UserCredit{}, &model.CreditLedger{})
	if err := db.Create(&model.User{Username: "admin", Password: "!", Role: model.RoleSuperAdmin}).Error; err != nil {
		t.Fatal(err)
	}
	secret := strings.Repeat("s", 32)
	var first atomic.Bool
	first.Store(failFirst)
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer "+secret || r.Method != "POST" {
			t.Error("missing service authorization")
		}
		switch r.URL.Path {
		case "/api/canvas/backend/exchange":
			fmt.Fprintf(w, `{"success":true,"data":{"subject":701,"username":"moon_701","display_name":" 月光工作室 ","grant":"%s"}}`, strings.Repeat("g", 43))
		case "/api/canvas/backend/pay":
			var p struct {
				Subject, Quota int
				Order, Grant   string
			}
			if json.NewDecoder(r.Body).Decode(&p) != nil || p.Subject != 701 || p.Quota != 500 || len(p.Order) != 32 || (p.Grant != "" && len(p.Grant) != 43) {
				t.Error("invalid debit")
			}
			if p.Grant == "" {
				fmt.Fprint(w, `{"success":true,"data":{"status":"denied"}}`)
				return
			}
			if first.Swap(false) {
				w.WriteHeader(503)
				return
			}
			fmt.Fprint(w, `{"success":true,"data":{"status":"paid"}}`)
		case "/api/canvas/backend/balance":
			fmt.Fprint(w, `{"success":true,"data":{"quota":1234,"payments":true}}`)
		default:
			t.Error(r.URL.Path)
		}
	}))
	t.Cleanup(server.Close)
	users := service.NewUserService(service.UserDeps{Repo: repository.NewUserRepository(db), Policy: sevenPolicy{}, JWTSecret: secret, JWTExpireHours: 1})
	s := service.NewSevenService(service.SevenConfig{Origin: server.URL, Secret: secret, UnitCost: 500, UnitCredits: 100, Label: "元"}, repository.NewSevenRepository(db), users)
	s.Client = server.Client()
	var session *service.SevenSession
	for range 2 {
		var err error
		session, err = s.Authenticate(t.Context(), 0, model.SevenAuth{}, service.ClientMeta{})
		if err != nil || session.Login.Role != model.RoleUser {
			t.Fatal(err)
		}
	}
	var links []model.SevenLink
	if err := db.Find(&links).Error; err != nil || len(links) != 1 {
		t.Fatal("wrong number of identities")
	}
	id := links[0].UserID
	wallet, err := s.Wallet(t.Context(), id, session.Proof)
	if err != nil || !wallet.Verified || wallet.Quota == nil || *wallet.Quota != 1234 {
		t.Fatal("wallet", err)
	}
	return db, s, id, session.Proof
}

func TestSevenConnectionSettings(t *testing.T) {
	db, s, _, _ := setupSeven(t, false)
	ctx := t.Context()
	s.Config.Origin = "https://old.example.com"
	hash, err := bcrypt.GenerateFromPassword([]byte("owner-password"), bcrypt.MinCost)
	if err != nil || db.Model(&model.User{}).Where("id=1").Update("password", string(hash)).Error != nil {
		t.Fatal("password fixture")
	}
	deployment := service.NewSevenDeployment(s.Config, s.Store, s.Users, "master")
	cfg, err := deployment.Connection(ctx)
	if err != nil || !cfg.Enabled || !cfg.HasSecret || cfg.Origin != s.Config.Origin {
		t.Fatal("missing environment fallback", err)
	}
	save := model.SevenConnectionInput{Origin: "https://ai.example.com", Enabled: true, Password: "owner-password"}
	if _, err = deployment.SaveConnection(ctx, 1, save); err == nil {
		t.Fatal("reusing credential on a different site")
	}
	secret := strings.Repeat("newkey77", 5)
	save.Secret = secret
	cfg, err = deployment.SaveConnection(ctx, 1, save)
	if err != nil || !cfg.HasSecret || cfg.Revision != 1 {
		t.Fatal("save", err)
	}
	other := service.NewSevenDeployment(s.Config, s.Store, s.Users, "master")
	current, err := other.Active(ctx)
	if err != nil || current.Config.Origin != save.Origin || current.Config.Secret != secret {
		t.Fatal("wrong dynamic config", err)
	}
	if _, err = other.SaveConnection(ctx, 1, save); err == nil {
		t.Fatal("stale overwrite")
	}
	var settings []model.SystemSetting
	var logs []model.AdminAuditLog
	if db.Find(&settings).Error != nil || db.Find(&logs).Error != nil || len(logs) == 0 {
		t.Fatal("missing audit")
	}
	raw, _ := json.Marshal([]any{settings, logs, cfg})
	if strings.Contains(string(raw), secret) || strings.Contains(string(raw), s.Config.Secret) {
		t.Fatal("credential leak")
	}
	save.Revision = 1
	save.Enabled = false
	save.Secret = ""
	if _, err = other.SaveConnection(ctx, 1, save); err != nil {
		t.Fatal(err)
	}
	if active, err := deployment.Active(ctx); err != nil || active != nil {
		t.Fatal("disabled setting must override env", err)
	}
	if _, err = current.Buy(ctx, 2, "", model.SevenBuy{ID: strings.Repeat("1", 32), Amount: 1, UnitCredits: 100, UnitCost: 500}); err == nil {
		t.Fatal("disabled integration")
	}
}

func TestSevenNewProfile(t *testing.T) {
	db, s, id, _ := setupSeven(t, false)
	var u model.User
	if err := db.First(&u, id).Error; err != nil || u.Username != "moon_701" || u.Nickname != "月光工作室" {
		t.Fatal("missing gateway profile", err)
	}
	if err := db.Model(&u).Updates(map[string]any{"username": "seven_existing", "nickname": "我的昵称"}).Error; err != nil {
		t.Fatal(err)
	}
	if _, err := s.Authenticate(t.Context(), 0, model.SevenAuth{}, service.ClientMeta{}); err != nil {
		t.Fatal(err)
	}
	if err := db.First(&u, id).Error; err != nil || u.Username != "seven_existing" || u.Nickname != "我的昵称" {
		t.Fatal("overwrote existing account", err)
	}
	// 另一个已注册用户占用同名时，必须创建独立账号，不能按名字自动关联。
	if err := db.Model(&u).Update("username", "moon_701").Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Model(&model.SevenLink{}).Where("user_id = ?", id).Update("subject", 702).Error; err != nil {
		t.Fatal(err)
	}
	if _, err := s.Authenticate(t.Context(), 0, model.SevenAuth{}, service.ClientMeta{}); err != nil {
		t.Fatal(err)
	}
	var other model.User
	if err := db.Last(&other).Error; err != nil || other.ID == id || !strings.HasPrefix(other.Username, "moon_701_") || other.Nickname != "月光工作室" {
		t.Fatal("collision", err)
	}
}

func TestSevenRejectsInvalidOrdersBeforeDebit(t *testing.T) {
	db, s, id, proof := setupSeven(t, false)
	for _, key := range []string{"0x" + strings.Repeat("a", 30), strings.Repeat("!", 32), strings.Repeat("F", 32)} {
		buy := model.SevenBuy{ID: key, Amount: 1, UnitCost: 500, UnitCredits: 100}
		if _, err := s.Buy(t.Context(), id, proof, buy); !errors.Is(err, errcode.ErrInvalidParams) {
			t.Errorf("expected invalid order number %q, got %v", key, err)
		}
	}
	var count int64
	if err := db.Model(&model.SevenOrder{}).Count(&count).Error; err != nil || count != 0 {
		t.Fatal("invalid orders must never reach the payment queue", err, count)
	}
}

func TestSevenLostResponseAndConcurrentRetry(t *testing.T) {
	db, s, id, proof := setupSeven(t, true)
	buy := model.SevenBuy{ID: strings.Repeat("a", 32), Amount: 1, UnitCost: 500, UnitCredits: 100}
	if _, err := s.Buy(t.Context(), id, "", buy); err == nil {
		t.Fatal("purchase without proof")
	}
	o, err := s.Buy(t.Context(), id, proof, buy)
	if err == nil || o == nil || o.Status != "pending" {
		t.Fatal("ambiguous debit must remain pending", err)
	}
	other := buy
	other.ID = strings.Repeat("b", 32)
	if _, err = s.Buy(t.Context(), id, proof, other); err == nil {
		t.Fatal("second pending purchase")
	}
	var wg sync.WaitGroup
	for range 6 {
		wg.Go(func() {
			o, e := s.Buy(t.Context(), id, proof, buy)
			if e != nil || o.Status != "paid" {
				t.Errorf("retry %v", e)
			}
		})
	}
	wg.Wait()
	assertSevenCredit(t, db, id)
	buy.UnitCredits++
	if _, err = s.Buy(t.Context(), id, proof, buy); !errors.Is(err, errcode.ErrInvalidParams) {
		t.Fatal("same order number cannot represent a new quote", err)
	}
}

func assertSevenCredit(t *testing.T, db *gorm.DB, id uint64) {
	t.Helper()
	var acc model.UserCredit
	if err := db.First(&acc, id).Error; err != nil || acc.Balance != 100 {
		t.Fatal("expected 100 credits", err, acc.Balance)
	}
	var n int64
	if err := db.Model(&model.CreditLedger{}).Where("user_id = ? AND type = ?", id, model.LedgerRecharge).Count(&n).Error; err != nil || n != 1 {
		t.Fatal("duplicate ledger", err)
	}
}

func TestSevenRenewedGrantDoesNotFundOldOrder(t *testing.T) {
	db, s, id, proof := setupSeven(t, true)
	buy := model.SevenBuy{ID: strings.Repeat("d", 32), Amount: 1, UnitCost: 500, UnitCredits: 100}
	if order, err := s.Buy(t.Context(), id, proof, buy); err == nil || order == nil || order.Status != "pending" {
		t.Fatal("expected outstanding order", err)
	}
	// 模拟撤销后再次授权，网关没有收到原扣款请求。
	if err := db.Model(&model.SevenLink{}).Where("user_id = ?", id).Update("grant_ref", strings.Repeat("n", 43)).Error; err != nil {
		t.Fatal(err)
	}
	order, err := s.Buy(t.Context(), id, proof, buy)
	if err != nil || order.Status != "denied" {
		t.Fatalf("old order used a replacement grant: %+v %v", order, err)
	}
	var acc model.UserCredit
	if err := db.First(&acc, id).Error; err != nil || acc.Balance != 0 {
		t.Fatal("unexpected credit", err, acc.Balance)
	}
}

func TestSevenBindingPreservesLocalCredits(t *testing.T) {
	db, s, first, _ := setupSeven(t, false)
	hash, err := bcrypt.GenerateFromPassword([]byte("local-example"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	ctx := t.Context()
	user := model.User{Username: "local", Password: string(hash), Role: model.RoleUser, Status: model.UserStatusActive}
	if err := db.Create(&user).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&model.UserCredit{UserID: user.ID, Balance: 37}).Error; err != nil {
		t.Fatal(err)
	}
	auth := model.SevenAuth{Password: "local-example"}
	if _, err := s.Authenticate(ctx, user.ID, auth, service.ClientMeta{}); err == nil {
		t.Fatal("must not rebind an existing identity")
	}
	// 切换到测试网关的另一个身份，原账号继续存在。
	if err := db.Model(&model.SevenLink{}).Where("user_id = ?", first).Update("subject", 702).Error; err != nil {
		t.Fatal(err)
	}
	if _, err := s.Authenticate(ctx, user.ID, model.SevenAuth{Password: "wrong"}, service.ClientMeta{}); !errors.Is(err, errcode.ErrInvalidCredential) {
		t.Fatal("wrong local password", err)
	}
	if _, err := s.Authenticate(ctx, user.ID, auth, service.ClientMeta{}); err != nil {
		t.Fatal(err)
	}
	login, err := s.Authenticate(ctx, 0, model.SevenAuth{}, service.ClientMeta{})
	if err != nil || login.Login == nil {
		t.Fatal("expected to sign into local account", err)
	}
	w, err := s.Wallet(ctx, user.ID, login.Proof)
	if err != nil || !w.Verified || w.Subject != 701 {
		t.Fatal("unexpected link", err)
	}
	var acc model.UserCredit
	if err := db.First(&acc, user.ID).Error; err != nil || acc.Balance != 37 {
		t.Fatal("changed existing credit", err, acc.Balance)
	}
}

func TestSevenUnlinkedWallet(t *testing.T) {
	_, s, id, proof := setupSeven(t, false)
	buy := model.SevenBuy{ID: strings.Repeat("b", 32), Amount: 1, UnitCost: 500, UnitCredits: 100}
	_, purchase := s.Buy(t.Context(), id+1, proof, buy)
	policy := s.Configure(t.Context(), id+1, proof, model.SevenPolicy{Amount: 1, Daily: 1, Threshold: 50}, 500, 100)
	for _, err := range []error{purchase, policy} {
		var business *errcode.Error
		if !errors.As(err, &business) || business.HTTPStatus() != http.StatusForbidden {
			t.Errorf("expected binding error, got %v", err)
		}
	}
}

func TestSevenRateChange(t *testing.T) {
	db, s, id, proof := setupSeven(t, true)
	ctx := t.Context()
	p := model.SevenPolicy{Amount: 1, Threshold: 1, Daily: 1}
	if err := s.Configure(ctx, id, proof, p, 500, 100); err != nil {
		t.Fatal(err)
	}
	b := model.SevenBuy{ID: strings.Repeat("e", 32), UnitCost: 500, UnitCredits: 100, Amount: 1}
	if o, err := s.Buy(ctx, id, proof, b); err == nil || o.Status != "pending" {
		t.Fatal("expected pending order")
	}
	for _, n := range []int{0, -1, 1_000_001} {
		if _, err := s.SetRate(ctx, 1, 100, n); err == nil {
			t.Fatalf("invalid credits %d", n)
		}
	}
	if _, err := s.SetRate(ctx, 1, 100, 3); err != nil {
		t.Fatal(err)
	}
	if _, err := s.SetRate(ctx, 1, 100, 5); err == nil {
		t.Fatal("overwrote concurrent edit")
	}
	other := service.NewSevenService(s.Config, repository.NewSevenRepository(db), s.Users)
	other.Client = s.Client
	w, err := other.Wallet(ctx, id, proof)
	if err != nil || w.SevenConfig.UnitCredits != 3 || w.Amount != 0 || s.Config.UnitCredits != 100 {
		t.Fatal("rate not durable or old policy still active", err)
	}
	if err := s.Configure(ctx, id, proof, p, 500, 100); err == nil {
		t.Fatal("stale auto rate")
	}
	if o, err := s.Buy(ctx, id, proof, b); err != nil || o.Credits != 100 || o.Status != "paid" {
		t.Fatal("pending order must keep original rate", err)
	}
	b.ID = strings.Repeat("f", 32)
	if _, err := s.Buy(ctx, id, proof, b); err == nil {
		t.Fatal("old quote allowed")
	}
	b.UnitCredits = 3
	if o, err := s.Buy(ctx, id, proof, b); err != nil || o.Credits != 3 || o.Status != "paid" {
		t.Fatal("new quote", err)
	}
	var account model.UserCredit
	if err := db.First(&account, id).Error; err != nil || account.Balance != 103 {
		t.Fatal("incorrect credits", err)
	}
	var audit model.AdminAuditLog
	if err := db.Where("action = ?", "settings.seven_rate").First(&audit).Error; err != nil || audit.ActorID != 1 {
		t.Fatal("audit missing", err)
	}
}

func TestSevenAutoIntegration(t *testing.T) {
	db, s, id, proof := setupSeven(t, false)
	p := model.SevenPolicy{Amount: 1, Daily: 1, Threshold: 100}
	if err := s.Configure(t.Context(), id, proof, p, 500, 100); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 25*time.Second)
	defer cancel()
	done := make(chan struct{})
	go func() { defer close(done); s.Run(ctx) }()
	defer func() { cancel(); <-done }()
	ticker := time.NewTicker(200 * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			t.Fatal("automatic purchase timeout")
		case <-ticker.C:
			var n int64
			if err := db.Model(&model.SevenOrder{}).Where("user_id = ? AND automatic AND status = ?", id, "paid").Count(&n).Error; err != nil {
				t.Fatal(err)
			}
			if n == 1 {
				assertSevenCredit(t, db, id)
				return
			}
		}
	}
}
