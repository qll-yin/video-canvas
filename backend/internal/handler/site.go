package handler

import (
	"bytes"
	"encoding/json"
	"html/template"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"

	"video-canvas/internal/model"
	"video-canvas/internal/pkg/response"
)

// GetSite 管理端和访客共用同一份公开视图。
func (h *AdminSettingsHandler) GetSite(c *gin.Context) {
	v, err := h.settings.Site(c.Request.Context())
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, v)
}

// UpdateSite 由路由校验超级管理员身份。
func (h *AdminSettingsHandler) UpdateSite(c *gin.Context) {
	var req model.SiteSettings
	if !BindJSON(c, &req) {
		return
	}
	v, err := h.settings.UpdateSite(c.Request.Context(), currentUserID(c), &req)
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, v)
}

var headTemplate = template.Must(template.New("site").Parse(`
<title>{{.SEOTitle}}</title>
<meta name="description" content="{{.SEODescription}}">
{{if .Keywords}}<meta name="keywords" content="{{.Keywords}}">{{end}}
<meta name="robots" content="{{if .Indexable}}index,follow{{else}}noindex,nofollow{{end}}">
{{if .Indexable}}<link rel="canonical" href="{{.URL}}/">{{end}}
<link rel="icon" href="{{.Favicon}}">
<link rel="apple-touch-icon" href="{{.Favicon}}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="{{.Name}}">
<meta property="og:title" content="{{.ShareTitle}}">
<meta property="og:description" content="{{.SEODescription}}">
<meta property="og:url" content="{{.URL}}/">
{{if .ShareImage}}<meta property="og:image" content="{{.ShareImage}}">{{end}}
`))

// SiteHead 为生产环境的 Nginx SSI 输出元信息。JSON 保留默认 HTML 转义，不能嵌入结束标签。
func (h *AdminSettingsHandler) SiteHead(c *gin.Context) {
	v, err := h.settings.Site(c.Request.Context())
	c.Header("Cache-Control", "no-store")
	if err != nil {
		c.Status(http.StatusServiceUnavailable)
		return
	}
	raw, err := json.Marshal(v)
	if err != nil {
		c.Status(http.StatusInternalServerError)
		return
	}
	v.Indexable = v.Indexable && c.GetHeader("X-Site-Public") == "1"
	if v.SEOTitle == "" {
		v.SEOTitle = v.Name
	}
	if v.SEODescription == "" {
		v.SEODescription = v.Description
	}
	if v.ShareTitle == "" {
		v.ShareTitle = v.SEOTitle
	}
	if v.Favicon == "" {
		v.Favicon = "/favicon.svg"
	}
	if strings.HasPrefix(v.ShareImage, "/") {
		v.ShareImage = v.URL + v.ShareImage
	}
	var buf bytes.Buffer
	if err = headTemplate.Execute(&buf, v); err != nil {
		c.Status(http.StatusInternalServerError)
		return
	}
	buf.WriteString(`<script type="application/json" id="site-config">`)
	buf.Write(raw)
	buf.WriteString("</script>")
	c.Data(http.StatusOK, "text/html; charset=utf-8", buf.Bytes())
}
