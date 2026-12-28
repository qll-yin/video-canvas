package model

// SevenConnectionInput 仅接受站点、开关及写入凭证，不接受外部回调路径。
type SevenConnectionInput struct {
	Origin   string `json:"origin" binding:"max=300"`
	Enabled  bool   `json:"enabled"`
	Revision int    `json:"revision" binding:"min=0"`
	Secret   string `json:"secret" binding:"max=256"`
	Password string `json:"password" binding:"required,max=72"`
}

// SevenConnectionView 不含密钥、密文或口令。
type SevenConnectionView struct {
	Origin         string `json:"origin"`
	Enabled        bool   `json:"enabled"`
	Revision       int    `json:"revision"`
	HasSecret      bool   `json:"has_secret"`
	CanStoreSecret bool   `json:"can_store_secret"`
}

// SevenPolicy 的金额按站点配置的整单位保存。全零表示关闭。
type SevenPolicy struct {
	Amount    int `gorm:"not null;default:0" json:"amount"`
	Threshold int `gorm:"not null;default:0" json:"threshold"`
	Daily     int `gorm:"not null;default:0" json:"daily"`
}

// SevenLink 按签发站点和网关用户编号绑定，敏感凭证不返回前端。
type SevenLink struct {
	UserID      uint64 `gorm:"primaryKey;autoIncrement:false" json:"-"`
	Issuer      string `gorm:"not null;uniqueIndex:seven_identity" json:"-"`
	Subject     int    `gorm:"not null;uniqueIndex:seven_identity" json:"subject"`
	GrantRef    string `gorm:"not null" json:"-"`
	ProofHash   string `gorm:"not null" json:"-"`
	ProofUntil  int64  `gorm:"not null" json:"-"`
	SevenPolicy `gorm:"embedded"`
	UnitCost    int   `gorm:"not null;default:0" json:"-"`
	UnitCredits int   `gorm:"not null;default:0" json:"-"`
	CheckAt     int64 `gorm:"not null;default:0;index:seven_links_due,where:amount > 0" json:"-"`
}

// SevenOrder 的金额和积分在首次提交时锁定，查单重试不按新费率换算。
type SevenOrder struct {
	ID        string `gorm:"primaryKey;size:32" json:"id"`
	UserID    uint64 `gorm:"not null;index:seven_orders_recent;uniqueIndex:seven_pending,where:status = 'pending'" json:"-"`
	Amount    int    `gorm:"not null" json:"amount"`
	Quota     int    `gorm:"not null" json:"quota"`
	Credits   int    `gorm:"not null" json:"credits"`
	GrantHash string `gorm:"not null" json:"-"`
	Automatic bool   `gorm:"not null" json:"automatic"`
	Status    string `gorm:"size:20;not null" json:"status"`
	Expires   int64  `gorm:"not null" json:"-"`
	Created   int64  `gorm:"not null;index:seven_orders_recent" json:"created"`
	RetryAt   int64  `gorm:"not null;default:0;index:seven_retry,where:status = 'pending'" json:"-"`
}

// SevenAuth 授权码兑换请求。
type SevenAuth struct {
	Code     string `json:"code" binding:"required,len=43"`
	Verifier string `json:"verifier" binding:"required,len=43"`
	Password string `json:"password" binding:"max=72"`
}

// SevenBuy 手动兑换请求，报价须与当前配置相同。
type SevenBuy struct {
	ID          string `json:"id" binding:"required,len=32,hexadecimal"`
	Amount      int    `json:"amount" binding:"required,min=1,max=1000"`
	UnitCost    int    `json:"unit_cost" binding:"required"`
	UnitCredits int    `json:"unit_credits" binding:"required"`
}
