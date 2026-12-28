package service

import (
	"context"
	"errors"
	"regexp"
	"time"

	"go.uber.org/zap"

	"video-canvas/internal/model"
	"video-canvas/internal/pkg/errcode"
	"video-canvas/internal/pkg/logger"
	"video-canvas/internal/repository"
)

// SevenWallet 向已登录用户展示网关余额、绑定和本地订单。
type SevenWallet struct {
	SevenConfig
	*model.SevenLink
	Orders   []model.SevenOrder `json:"orders"`
	Quota    *int64             `json:"quota"`
	Payments bool               `json:"payments"`
	Verified bool               `json:"verified"`
}

// currentLink 读取当前授权后立即释放账户锁，避免在网络请求期间占用事务。
func (s *SevenService) currentLink(ctx context.Context, id uint64) (*model.SevenLink, error) {
	var link *model.SevenLink
	err := s.Store.WithTx(ctx, func(tx repository.SevenTx) error {
		var err error
		link, err = tx.LockLink(ctx, id)
		return err
	})
	return link, err
}

// Wallet 即使网关临时不可用也允许查看本地订单、关闭自动兑换。
func (s *SevenService) Wallet(ctx context.Context, id uint64, proof string) (*SevenWallet, error) {
	cfg, err := s.Quote(ctx)
	if err != nil {
		return nil, err
	}
	view := &SevenWallet{SevenConfig: cfg}
	l, err := s.currentLink(ctx, id)
	if errors.Is(err, repository.ErrNotFound) {
		return view, nil
	}
	if err != nil {
		return nil, err
	}
	if l.Issuer != s.Config.Origin {
		return nil, sevenConflict
	}
	view.SevenLink = l
	view.Orders, err = s.Store.Recent(ctx, id)
	if err != nil {
		return nil, err
	}
	reply, err := s.call(ctx, "balance", map[string]any{"subject": l.Subject, "grant": l.GrantRef})
	if err == nil {
		view.Quota = &reply.Data.Quota
		view.Payments = reply.Data.Payments
		view.Verified = verified(l, proof)
	}
	return view, nil
}

// verified 本地登录令牌不能单独授权扣款；需要本次 7Code 登录的短效凭据。
func verified(l *model.SevenLink, proof string) bool {
	return len(proof) == 64 && l.ProofUntil > time.Now().Unix() && l.ProofHash == sevenDigest(proof)
}

// ValidSevenPolicy 单次兑换后必须能恢复到阈值，避免静止账户反复充值。
func ValidSevenPolicy(p model.SevenPolicy, credits int) bool {
	return p == (model.SevenPolicy{}) || (p.Amount >= 1 && p.Amount <= 1000 && p.Threshold > 0 && p.Threshold <= credits*p.Amount && p.Daily >= p.Amount && p.Daily <= 10000)
}

// SevenDue 按结算余额判断，忽略暂时冻结的部分。
func SevenDue(p model.SevenPolicy, balance, spent, credits int) bool {
	return p.Amount > 0 && ValidSevenPolicy(p, credits) && balance >= 0 && balance < p.Threshold && spent <= p.Daily-p.Amount
}

// Configure 用户主动开启自动兑换，保存当时的价格，价格变化后必须重新授权。
func (s *SevenService) Configure(ctx context.Context, id uint64, proof string, p model.SevenPolicy, cost, credits int) error {
	if credits > 1_000_000 || !ValidSevenPolicy(p, credits) {
		return errcode.ErrInvalidParams
	}
	return s.withRate(ctx, false, func(tx repository.SevenTx, cfg SevenConfig) error {
		if p.Amount > 0 && (cost != cfg.UnitCost || credits != cfg.UnitCredits) {
			return sevenRateChanged
		}
		l, err := tx.LockLink(ctx, id)
		if errors.Is(err, repository.ErrNotFound) {
			return sevenDenied
		}
		if err != nil {
			return err
		}
		if p.Amount > 0 && (!verified(l, proof) || l.Issuer != s.Config.Origin) {
			return sevenDenied
		}
		l.SevenPolicy = p
		l.UnitCost = cfg.UnitCost
		l.UnitCredits = cfg.UnitCredits
		l.CheckAt = 0
		return tx.StoreLink(ctx, l, false)
	})
}

// 与网关使用同一种订单号格式，避免无法处理的订单占住待付款名额。
var sevenOrderID = regexp.MustCompile(`^[0-9a-f]{32}$`)

// Buy 同一请求重试返回原订单，价格在下单前校验并锁定。
func (s *SevenService) Buy(ctx context.Context, id uint64, proof string, b model.SevenBuy) (*model.SevenOrder, error) {
	if b.Amount < 1 || b.Amount > 1000 || !sevenOrderID.MatchString(b.ID) {
		return nil, errcode.ErrInvalidParams
	}
	var order *model.SevenOrder
	err := s.withRate(ctx, false, func(tx repository.SevenTx, cfg SevenConfig) error {
		l, err := tx.LockLink(ctx, id)
		if errors.Is(err, repository.ErrNotFound) {
			return sevenDenied
		}
		if err != nil {
			return err
		}
		if !verified(l, proof) || l.Issuer != s.Config.Origin {
			return sevenDenied
		}
		order, err = tx.Order(ctx, id, b.ID)
		if err == nil {
			return validateSevenRetry(order, b)
		}
		if !errors.Is(err, repository.ErrNotFound) {
			return err
		}
		if b.UnitCost != cfg.UnitCost || b.UnitCredits != cfg.UnitCredits {
			return sevenRateChanged
		}
		order = cfg.newOrder(l, b.ID, b.Amount, false, time.Now().Unix())
		return tx.Insert(ctx, order)
	})
	if errors.Is(err, repository.ErrDuplicate) {
		return nil, sevenBusy
	}
	if err != nil {
		return nil, err
	}
	if order.Status == "pending" {
		err = s.process(ctx, order)
	}
	return order, err
}

// validateSevenRetry 拒绝复用订单号变更金额或冒充自动兑换。
func validateSevenRetry(order *model.SevenOrder, b model.SevenBuy) error {
	if order.Automatic || order.Amount != b.Amount ||
		order.Quota/b.Amount != b.UnitCost || order.Credits/b.Amount != b.UnitCredits {
		return errcode.ErrInvalidParams
	}
	return nil
}

// newOrder 网关只允许首笔请求在两分钟内扣款，过期仍可取回此前的确定结果。
func (cfg SevenConfig) newOrder(link *model.SevenLink, key string, amount int, auto bool, now int64) *model.SevenOrder {
	return &model.SevenOrder{
		ID: key, UserID: link.UserID, GrantHash: sevenDigest(link.GrantRef),
		Amount: amount, Automatic: auto, Status: "pending",
		Quota: amount * cfg.UnitCost, Credits: amount * cfg.UnitCredits,
		Created: now, Expires: now + 120, RetryAt: now + 15,
	}
}

// process 远程 I/O 在事务外。未收到确定结果时保留 pending，由后台按同一订单号重试。
func (s *SevenService) process(ctx context.Context, o *model.SevenOrder) error {
	l, err := s.currentLink(ctx, o.UserID)
	if err != nil {
		return err
	}
	if l.Issuer != s.Config.Origin {
		return sevenConflict
	}
	// 旧授权撤销后仅核对原单。空授权可以查回已支付结果，不能发起新扣款。
	grant := ""
	if o.GrantHash == sevenDigest(l.GrantRef) {
		grant = l.GrantRef
	}
	reply, err := s.call(ctx, "pay", map[string]any{
		"subject": l.Subject, "grant": grant, "order": o.ID,
		"quota": o.Quota, "expires": o.Expires,
	})
	if err != nil {
		return err
	}
	status := reply.Data.Status
	if status != "paid" && status != "denied" && status != "insufficient" {
		return sevenUnavailable
	}
	if err := s.settle(ctx, o, status); err != nil {
		return err
	}
	o.Status = status
	return nil
}

// settle 在同一事务中核对网关终态、更新自动兑换规则并完成积分入账。
func (s *SevenService) settle(ctx context.Context, o *model.SevenOrder, status string) error {
	return s.Store.WithTx(ctx, func(tx repository.SevenTx) error {
		link, e := tx.LockLink(ctx, o.UserID)
		if e != nil {
			return e
		}
		current, e := tx.Order(ctx, o.UserID, o.ID)
		if e != nil {
			return e
		}
		if current.Status == status {
			return nil
		}
		if current.Status != "pending" {
			return sevenConflict
		}
		if o.Automatic && status != "paid" && o.GrantHash == sevenDigest(link.GrantRef) {
			link.SevenPolicy = model.SevenPolicy{}
			if e = tx.StoreLink(ctx, link, false); e != nil {
				return e
			}
		}
		return tx.Complete(ctx, o, status)
	})
}

// auto 账户行锁与单笔待处理索引保证多个实例不会同时重复发起。
func (s *SevenService) auto(ctx context.Context, id uint64, now int64) error {
	var o *model.SevenOrder
	err := s.withRate(ctx, false, func(tx repository.SevenTx, cfg SevenConfig) error {
		l, e := tx.LockLink(ctx, id)
		if e != nil {
			return e
		}
		if l.Amount == 0 || l.CheckAt > now {
			return nil
		}
		u, e := tx.User(ctx, id)
		if e != nil && !errors.Is(e, repository.ErrNotFound) {
			return e
		}
		if u == nil || u.Status != model.UserStatusActive || l.Issuer != s.Config.Origin || l.UnitCost != cfg.UnitCost || l.UnitCredits != cfg.UnitCredits {
			l.SevenPolicy = model.SevenPolicy{}
			return tx.StoreLink(ctx, l, false)
		}
		l.CheckAt = now + 60
		if e = tx.StoreLink(ctx, l, false); e != nil {
			return e
		}
		// 每日上限按北京时间零点重置，和部署主机时区无关。
		start := (now+8*3600)/86400*86400 - 8*3600
		balance, spent, e := tx.AutoState(ctx, id, start)
		if e != nil || !SevenDue(l.SevenPolicy, balance, spent, l.UnitCredits) {
			return e
		}
		o = cfg.newOrder(l, sevenRandom(16), l.Amount, true, now)
		return tx.Insert(ctx, o)
	})
	if err != nil || o == nil {
		return err
	}
	return s.process(ctx, o)
}

// Run 在服务启动和运行中持续补单；停机时未完成的订单由下次启动恢复。
func (s *SevenService) Run(ctx context.Context) {
	ticker := time.NewTicker(10 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case t := <-ticker.C:
			current, err := s.Active(ctx)
			if err != nil {
				logger.Warn("读取 7Code 接入配置失败", zap.Error(err))
				continue
			}
			if current != nil {
				current.scan(ctx, t.Unix())
			}
		}
	}
}

// scan 优先恢复未确认的扣款，单条失败不能阻塞其他用户。
func (s *SevenService) scan(ctx context.Context, now int64) {
	rows, ids, err := s.Store.Due(ctx, now)
	if err != nil {
		logger.Error("读取 7Code 兑换队列失败", zap.Error(err))
		return
	}
	for i := range rows {
		if ctx.Err() != nil {
			return
		}
		o := &rows[i]
		if err = s.Store.Delay(ctx, o.UserID, o.ID, now+60); err == nil {
			err = s.process(ctx, o)
		}
		if err != nil {
			logger.Warn("7Code 待补单", zap.String("order", o.ID), zap.Error(err))
		}
	}
	for _, id := range ids {
		if ctx.Err() != nil {
			return
		}
		if e := s.auto(ctx, id, time.Now().Unix()); e != nil && !errors.Is(e, repository.ErrDuplicate) {
			logger.Warn("7Code 自动兑换未完成", zap.Uint64("user_id", id), zap.Error(e))
		}
	}
}
