package handler

import (
	"github.com/gin-gonic/gin"

	"video-canvas/internal/model"
	"video-canvas/internal/pkg/errcode"
	"video-canvas/internal/pkg/response"
	"video-canvas/internal/service"
)

// SevenHandler 对接 7Code 登录与钱包。
type SevenHandler struct{ Service *service.SevenService }

// Config 返回可公开的网关站点和报价。
func (h *SevenHandler) Config(c *gin.Context) {
	s, err := h.Service.Active(c.Request.Context())
	if s == nil {
		sevenResult(c, gin.H{"origin": ""}, err)
		return
	}
	data, err := s.Quote(c.Request.Context())
	sevenResult(c, data, err)
}

// Connection 展示脱敏的快捷登录配置。
func (h *SevenHandler) Connection(c *gin.Context) {
	data, err := h.Service.Connection(c.Request.Context())
	sevenResult(c, data, err)
}

// UpdateConnection 更新画布信任的 7Code 服务，路由限制超级管理员。
func (h *SevenHandler) UpdateConnection(c *gin.Context) {
	var req model.SevenConnectionInput
	if !BindJSON(c, &req) {
		return
	}
	data, err := h.Service.SaveConnection(c.Request.Context(), currentUserID(c), req)
	sevenResult(c, data, err)
}

func (h *SevenHandler) active(c *gin.Context) *service.SevenService {
	s, err := h.Service.Active(c.Request.Context())
	if err != nil {
		sevenResult(c, nil, err)
		return nil
	}
	if s == nil {
		sevenResult(c, nil, errcode.ErrForbidden.WithMsg("7Code 接入已关闭"))
	}
	return s
}

// UpdateRate 单独调整 7Code 每单位兑换的积分，不修改模型定价。
func (h *SevenHandler) UpdateRate(c *gin.Context) {
	var req struct {
		Expected    int `json:"expected" binding:"required,min=1,max=1000000"`
		UnitCredits int `json:"unit_credits" binding:"required,min=1,max=1000000"`
	}
	if !BindJSON(c, &req) {
		return
	}
	s := h.active(c)
	if s == nil {
		return
	}
	data, err := s.SetRate(c.Request.Context(), currentUserID(c), req.Expected, req.UnitCredits)
	sevenResult(c, data, err)
}

// Login 使用授权码登录。
func (h *SevenHandler) Login(c *gin.Context) { h.authenticate(c, 0) }

// Bind 为当前用户绑定或验证 7Code 身份。
func (h *SevenHandler) Bind(c *gin.Context) { h.authenticate(c, currentUserID(c)) }
func (h *SevenHandler) authenticate(c *gin.Context, id uint64) {
	var req model.SevenAuth
	if !BindJSON(c, &req) {
		return
	}
	s := h.active(c)
	if s == nil {
		return
	}
	data, err := s.Authenticate(c.Request.Context(), id, req, clientMeta(c))
	sevenResult(c, data, err)
}

// Wallet 查询余额和订单。
func (h *SevenHandler) Wallet(c *gin.Context) {
	var req struct {
		Proof string `json:"proof"`
	}
	if !BindJSON(c, &req) {
		return
	}
	s := h.active(c)
	if s == nil {
		return
	}
	data, err := s.Wallet(c.Request.Context(), currentUserID(c), req.Proof)
	sevenResult(c, data, err)
}

// Configure 设置自动兑换。
func (h *SevenHandler) Configure(c *gin.Context) {
	var req struct {
		model.SevenPolicy
		Proof       string `json:"proof"`
		UnitCost    int    `json:"unit_cost"`
		UnitCredits int    `json:"unit_credits"`
	}
	if !BindJSON(c, &req) {
		return
	}
	s := h.active(c)
	if s == nil {
		return
	}
	err := s.Configure(c.Request.Context(), currentUserID(c), req.Proof, req.SevenPolicy, req.UnitCost, req.UnitCredits)
	sevenResult(c, nil, err)
}

// Buy 发起一次手动兑换。
func (h *SevenHandler) Buy(c *gin.Context) {
	var req struct {
		model.SevenBuy
		Proof string `json:"proof"`
	}
	if !BindJSON(c, &req) {
		return
	}
	s := h.active(c)
	if s == nil {
		return
	}
	data, err := s.Buy(c.Request.Context(), currentUserID(c), req.Proof, req.SevenBuy)
	sevenResult(c, data, err)
}
func sevenResult(c *gin.Context, data any, err error) {
	c.Header("Cache-Control", "no-store")
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, data)
}
