package service

import (
	"context"
	"net/http"
	"strconv"

	"video-canvas/internal/pkg/errcode"
	"video-canvas/internal/repository"
)

var sevenRateChanged = errcode.New(59005, "兑换比例已变更，请刷新后重试", http.StatusConflict)

// withRate 在请求内生成报价快照，避免跨进程缓存失效和共享配置读写竞争。
func (s *SevenService) withRate(ctx context.Context, write bool, fn func(repository.SevenTx, SevenConfig) error) error {
	return s.Store.WithTx(ctx, func(tx repository.SevenTx) error {
		if e := s.checkConnection(ctx, tx); e != nil {
			return e
		}
		raw, err := tx.ReadRate(ctx, write)
		if err != nil {
			return err
		}
		cfg := s.Config
		if raw != "" {
			n, e := strconv.Atoi(raw)
			if e != nil || n < 1 || n > 1_000_000 {
				return sevenUnavailable
			}
			cfg.UnitCredits = n
		}
		return fn(tx, cfg)
	})
}

// Quote 读取当前站点报价，未保存过时沿用部署配置。
func (s *SevenService) Quote(ctx context.Context) (SevenConfig, error) {
	cfg := s.Config
	if s.Store == nil {
		return cfg, nil
	}
	err := s.withRate(ctx, false, func(_ repository.SevenTx, current SevenConfig) error { cfg = current; return nil })
	return cfg, err
}

// SetRate 校验管理员打开页面时的旧报价，避免覆盖其他管理员的修改。
func (s *SevenService) SetRate(ctx context.Context, actor uint64, expected, next int) (SevenConfig, error) {
	var cfg SevenConfig
	if next < 1 || next > 1_000_000 || expected < 1 {
		return cfg, errcode.ErrInvalidParams
	}
	err := s.withRate(ctx, true, func(tx repository.SevenTx, current SevenConfig) error {
		if current.UnitCredits != expected {
			return sevenRateChanged
		}
		cfg = current
		if expected == next {
			return nil
		}
		cfg.UnitCredits = next
		return tx.SaveRate(ctx, actor, expected, next)
	})
	return cfg, err
}
