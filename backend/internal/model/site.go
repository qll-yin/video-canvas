package model

// SiteSettings 仅包含可直接公开的站点展示配置。接入密钥与回调白名单独立管理。
type SiteSettings struct {
	Name           string `json:"name"`
	EnglishName    string `json:"english_name"`
	Signature      bool   `json:"signature"`
	Slogan         string `json:"slogan"`
	Description    string `json:"description"`
	URL            string `json:"url"`
	Contact        string `json:"contact"`
	ICP            string `json:"icp"`
	Copyright      string `json:"copyright"`
	Logo           string `json:"logo"`
	LogoDark       string `json:"logo_dark"`
	Favicon        string `json:"favicon"`
	ShareImage     string `json:"share_image"`
	SEOTitle       string `json:"seo_title"`
	SEODescription string `json:"seo_description"`
	Keywords       string `json:"keywords"`
	ShareTitle     string `json:"share_title"`
	Indexable      bool   `json:"indexable"`
	Theme          string `json:"theme"`
	BrandColor     string `json:"brand_color"`
}
