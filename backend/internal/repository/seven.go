package repository

import (
	"context"
	"encoding/json"
	"strconv"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"video-canvas/internal/model"
)

// SevenRepository 处理 7Code 账户与订单持久化。
type SevenRepository struct{ db *gorm.DB }

// NewSevenRepository 创建兑换仓储。
func NewSevenRepository(db *gorm.DB) *SevenRepository { return &SevenRepository{db} }

// SevenTx 限制事务内可用的数据库操作。
type SevenTx interface {
	ReadConnection(ctx context.Context, write bool) (string, error)
	HasPending(ctx context.Context) (bool, error)
	SaveConnection(ctx context.Context, actor uint64, raw string, reset bool, detail []byte) error
	ReadRate(ctx context.Context, write bool) (string, error)
	SaveRate(ctx context.Context, actor uint64, previous, next int) error
	Ensure(context.Context, uint64, int) error
	Initialized(context.Context) (bool, error)
	LockIdentity(ctx context.Context, issuer string, subject int) (*model.SevenLink, error)
	LockLink(ctx context.Context, id uint64) (*model.SevenLink, error)
	StoreLink(ctx context.Context, l *model.SevenLink, create bool) error
	UsernameExists(ctx context.Context, username string) (bool, error)
	CreateUser(ctx context.Context, u *model.User, initial int) error
	User(ctx context.Context, id uint64) (*model.User, error)
	Order(ctx context.Context, id uint64, key string) (*model.SevenOrder, error)
	Insert(ctx context.Context, o *model.SevenOrder) error
	AutoState(ctx context.Context, id uint64, start int64) (int, int, error)
	Complete(ctx context.Context, o *model.SevenOrder, status string) error
}

const sevenConnectionKey = "seven_connection"

// ReadConnection 统一在锁账户和费率之前获取连接锁。
func (r *SevenRepository) ReadConnection(ctx context.Context, write bool) (string, error) {
	db := r.db.WithContext(ctx)
	lock := "SELECT pg_advisory_xact_lock_shared(73102603)"
	if write {
		lock = "SELECT pg_advisory_xact_lock(73102603)"
	}
	if err := db.Exec(lock).Error; err != nil {
		return "", err
	}
	var values []string
	if err := db.Model(&model.SystemSetting{}).Where("key = ?", sevenConnectionKey).Pluck("value", &values).Error; err != nil {
		return "", err
	}
	if len(values) == 0 {
		return "", nil
	}
	return values[0], nil
}

// HasPending 防止变更支付目标导致待入账订单发往其他站点。
func (r *SevenRepository) HasPending(ctx context.Context) (bool, error) {
	var count int64
	err := r.db.WithContext(ctx).Model(&model.SevenOrder{}).Where("status = ?", "pending").Count(&count).Error
	return count > 0, err
}

// SaveConnection 保存加密配置，并在停用或换站时清除旧的兑换凭据和自动规则。
func (r *SevenRepository) SaveConnection(ctx context.Context, actor uint64, raw string, reset bool, detail []byte) error {
	db := r.db.WithContext(ctx)
	if err := NewSystemSettingRepository(db).SetMany(ctx, map[string]string{sevenConnectionKey: raw}, actor); err != nil {
		return err
	}
	if reset {
		if err := db.Model(&model.SevenLink{}).Where("user_id > 0").Updates(map[string]any{"proof_hash": "", "proof_until": 0, "amount": 0, "threshold": 0, "daily": 0}).Error; err != nil {
			return err
		}
	}
	return db.Create(&model.AdminAuditLog{ActorID: actor, Action: "settings.seven_connection", TargetType: model.AdminAuditTargetSettings, DetailJSON: model.JSONText(detail)}).Error
}

const sevenRateKey = "seven_credits_per_unit"

// ReadRate 用事务锁保护首次设置前的空行。下单共享读锁，改价独占，均先于账户锁。
func (r *SevenRepository) ReadRate(ctx context.Context, write bool) (string, error) {
	db := r.db.WithContext(ctx)
	lock := "SELECT pg_advisory_xact_lock_shared(73102602)"
	if write {
		lock = "SELECT pg_advisory_xact_lock(73102602)"
	}
	if err := db.Exec(lock).Error; err != nil {
		return "", err
	}
	var rows []string
	if err := db.Model(&model.SystemSetting{}).Where("key = ?", sevenRateKey).Pluck("value", &rows).Error; err != nil {
		return "", err
	}
	if len(rows) == 0 {
		return "", nil
	}
	return rows[0], nil
}

// SaveRate 和已取得的排他锁共用事务，防止调价再调回后旧授权自动恢复。
func (r *SevenRepository) SaveRate(ctx context.Context, actor uint64, previous, next int) error {
	db := r.db.WithContext(ctx)
	kv := map[string]string{sevenRateKey: strconv.Itoa(next)}
	if err := NewSystemSettingRepository(db).SetMany(ctx, kv, actor); err != nil {
		return err
	}
	res := db.Model(&model.SevenLink{}).Where("amount > 0").Updates(map[string]any{"amount": 0, "threshold": 0, "daily": 0})
	if res.Error != nil {
		return res.Error
	}
	detail, err := json.Marshal(map[string]any{"before": previous, "after": next, "disabled_policies": res.RowsAffected})
	if err != nil {
		return err
	}
	return db.Create(&model.AdminAuditLog{ActorID: actor, Action: "settings.seven_rate", TargetType: model.AdminAuditTargetSettings, DetailJSON: model.JSONText(detail)}).Error
}

// WithTx 在同一数据库事务中运行回调。
func (r *SevenRepository) WithTx(ctx context.Context, fn func(SevenTx) error) error {
	return r.db.WithContext(ctx).Transaction(func(db *gorm.DB) error { return fn(&SevenRepository{db}) })
}

// LockIdentity 按签发方和账号编号串行化首次绑定。
func (r *SevenRepository) LockIdentity(ctx context.Context, issuer string, subject int) (*model.SevenLink, error) {
	if err := NewUserRepository(r.db).LockRegistration(ctx); err != nil {
		return nil, err
	}
	var l model.SevenLink
	err := r.db.WithContext(ctx).Clauses(clause.Locking{Strength: "UPDATE"}).Where("issuer = ? AND subject = ?", issuer, subject).Take(&l).Error
	return &l, translate(err)
}

// LockLink 锁定当前用户的绑定。
func (r *SevenRepository) LockLink(ctx context.Context, id uint64) (*model.SevenLink, error) {
	var l model.SevenLink
	err := r.db.WithContext(ctx).Clauses(clause.Locking{Strength: "UPDATE"}).Where("user_id = ?", id).Take(&l).Error
	return &l, translate(err)
}

// StoreLink 新增或更新绑定。
func (r *SevenRepository) StoreLink(ctx context.Context, l *model.SevenLink, create bool) error {
	db := r.db.WithContext(ctx)
	if create {
		return translate(db.Create(l).Error)
	}
	return db.Model(l).Select("*").Updates(l).Error
}

// Ensure 给未初始化积分的老账号建账。
func (r *SevenRepository) Ensure(ctx context.Context, id uint64, initial int) error {
	return insertInitialCredit(ctx, r.db, id, initial)
}

// Initialized 确认本地超级管理员已完成初始化。
func (r *SevenRepository) Initialized(ctx context.Context) (bool, error) {
	n, err := NewUserRepository(r.db).CountByRole(ctx, model.RoleSuperAdmin)
	return n > 0, err
}

// UsernameExists 与普通注册共用同一把注册锁和用户名检查（含已删除账号）。
func (r *SevenRepository) UsernameExists(ctx context.Context, name string) (bool, error) {
	return NewUserRepository(r.db).UsernameExists(ctx, name)
}

// CreateUser 原子创建普通用户和积分账户。
func (r *SevenRepository) CreateUser(ctx context.Context, u *model.User, initial int) error {
	users := NewUserRepository(r.db)
	if err := users.Create(ctx, u); err != nil {
		return err
	}
	return users.CreateCredit(ctx, u.ID, initial)
}

// User 按本地编号获取用户。
func (r *SevenRepository) User(ctx context.Context, id uint64) (*model.User, error) {
	return NewUserRepository(r.db).GetByID(ctx, id)
}

// Order 按用户和订单号加锁查询。
func (r *SevenRepository) Order(ctx context.Context, id uint64, key string) (*model.SevenOrder, error) {
	var o model.SevenOrder
	err := r.db.WithContext(ctx).Clauses(clause.Locking{Strength: "UPDATE"}).Where("user_id = ? AND id = ?", id, key).Take(&o).Error
	return &o, translate(err)
}

// Insert 写入待扣款订单，并发重复提交返回 ErrDuplicate。
func (r *SevenRepository) Insert(ctx context.Context, o *model.SevenOrder) error {
	err := r.db.WithContext(ctx).Create(o).Error
	if isUniqueViolation(err) {
		return ErrDuplicate
	}
	return err
}

// AutoState 只看结算余额。待确认订单计入限额，冻结中的视频不触发兑换。
func (r *SevenRepository) AutoState(ctx context.Context, id uint64, start int64) (int, int, error) {
	acc, err := NewGenerationTaskRepository(r.db).LockCredit(ctx, id)
	if err != nil {
		return 0, 0, err
	}
	var spent int
	err = r.db.WithContext(ctx).Model(&model.SevenOrder{}).Where("user_id = ? AND automatic AND created >= ? AND status IN ?", id, start, []string{"pending", "paid"}).Select("COALESCE(SUM(amount),0)").Scan(&spent).Error
	return acc.Balance, spent, err
}

// Complete 调用者已锁定订单，订单终态、充值流水与积分余额同生效。
func (r *SevenRepository) Complete(ctx context.Context, o *model.SevenOrder, status string) error {
	db := r.db.WithContext(ctx)
	res := db.Model(o).Where("user_id = ? AND status = ?", o.UserID, "pending").Update("status", status)
	if res.Error != nil || res.RowsAffected != 1 {
		return translateOrderUpdate(res)
	}
	if status != "paid" {
		return nil
	}
	tasks := NewGenerationTaskRepository(db)
	if err := tasks.AddCredit(ctx, o.UserID, o.Credits, 0); err != nil {
		return err
	}
	return db.Create(&model.CreditLedger{UserID: o.UserID, Type: model.LedgerRecharge, Amount: o.Credits, Note: "7Code 兑换 " + o.ID, CreatedAt: time.Now()}).Error
}

func translateOrderUpdate(res *gorm.DB) error {
	if res.Error != nil {
		return res.Error
	}
	return ErrNotFound
}

// Recent 按时间倒序列出最近五笔兑换。
func (r *SevenRepository) Recent(ctx context.Context, id uint64) ([]model.SevenOrder, error) {
	var rows []model.SevenOrder
	err := r.db.WithContext(ctx).Where("user_id = ?", id).Order("created DESC").Limit(5).Find(&rows).Error
	return rows, err
}

// Due 读取到期的补单与自动兑换检查。
func (r *SevenRepository) Due(ctx context.Context, now int64) ([]model.SevenOrder, []uint64, error) {
	var rows []model.SevenOrder
	var ids []uint64
	db := r.db.WithContext(ctx)
	if err := db.Where("status = ? AND retry_at <= ?", "pending", now).Order("retry_at").Limit(50).Find(&rows).Error; err != nil {
		return nil, nil, err
	}
	err := db.Model(&model.SevenLink{}).Where("amount > 0 AND check_at <= ?", now).Order("check_at").Limit(100).Pluck("user_id", &ids).Error
	return rows, ids, err
}

// Delay 将仍未完成的订单延迟到下一次重试。
func (r *SevenRepository) Delay(ctx context.Context, id uint64, key string, next int64) error {
	return r.db.WithContext(ctx).Model(&model.SevenOrder{}).Where("user_id = ? AND id = ? AND status = ?", id, key, "pending").Update("retry_at", next).Error
}
