package service

import (
	"context"
	"encoding/json"
	"net/url"
	"path"
	"regexp"
	"strings"
	"unicode/utf8"

	"video-canvas/internal/model"
	"video-canvas/internal/pkg/errcode"
)

const siteKey = "site_public"
const defaultEnglishName = "Opening Act"

var brandColor = regexp.MustCompile("^#[0-9a-fA-F]{6}$")

// Site 仅解码指定的公开项，避免泄漏其他系统配置。
func (s *SettingsService) Site(ctx context.Context) (*model.SiteSettings, error) {
	kv, err := s.repo.GetAll(ctx)
	if err != nil {
		return nil, err
	}
	v := &model.SiteSettings{Name: "开场有戏", EnglishName: defaultEnglishName, Signature: true, Slogan: "第一秒，就让人入戏。", Description: "AI 短剧与视频创作平台", URL: "https://video.7code.cc", Indexable: true, Theme: "dark", BrandColor: "#51d4e0"}
	if raw := kv[siteKey]; raw != "" {
		if err = json.Unmarshal([]byte(raw), v); err != nil {
			return nil, err
		}
		if err = validateSite(v); err != nil {
			return nil, err
		}
	}
	return v, nil
}

func siteImage(raw string) bool {
	if raw == "" {
		return true
	}
	u, err := url.Parse(raw)
	if err != nil || len(raw) > 2048 || u.User != nil || strings.ContainsAny(u.Path, "\\\r\n") {
		return false
	}
	if u.Scheme != "" {
		return u.Scheme == "https" && u.Hostname() != ""
	}
	return strings.HasPrefix(raw, "/files/") && path.Clean(u.Path) == u.Path && u.Path != "/files/"
}

func validateSite(v *model.SiteSettings) error {
	v.Name = strings.TrimSpace(v.Name)
	if v.Name == "" || utf8.RuneCountInString(v.Name) > 32 {
		return errcode.ErrInvalidParams.WithMsg("站点名称须为 1 至 32 个字符")
	}
	v.EnglishName = strings.TrimSpace(v.EnglishName)
	if v.EnglishName == "" {
		v.EnglishName = defaultEnglishName
	}
	if utf8.RuneCountInString(v.EnglishName) > 48 || strings.ContainsAny(v.EnglishName, "\r\n\u2028\u2029") {
		return errcode.ErrInvalidParams.WithMsg("英文名称请使用单行文字，最多 48 个字符")
	}
	if v.Theme != "dark" && v.Theme != "light" && v.Theme != "system" || !brandColor.MatchString(v.BrandColor) {
		return errcode.ErrInvalidParams.WithMsg("请检查主题和品牌色")
	}
	if v.URL = SevenOrigin(v.URL); v.URL == "" {
		return errcode.ErrInvalidParams.WithMsg("请填写有效的 HTTPS 站点地址")
	}
	for _, raw := range []string{v.Logo, v.LogoDark, v.Favicon, v.ShareImage} {
		if !siteImage(raw) {
			return errcode.ErrInvalidParams.WithMsg("请使用站内文件或 HTTPS 图片")
		}
	}
	for _, raw := range []string{v.Slogan, v.Description, v.Contact, v.ICP, v.Copyright, v.SEOTitle, v.SEODescription, v.Keywords, v.ShareTitle} {
		if utf8.RuneCountInString(raw) > 300 {
			return errcode.ErrInvalidParams.WithMsg("站点文案请控制在 300 字以内")
		}
	}
	return nil
}

// UpdateSite 以单个配置项原子写入，站点 URL 仅用于页面元信息。
func (s *SettingsService) UpdateSite(ctx context.Context, actorID uint64, v *model.SiteSettings) (*model.SiteSettings, error) {
	if err := validateSite(v); err != nil {
		return nil, err
	}
	data, err := json.Marshal(v)
	if err != nil {
		return nil, err
	}
	if err = s.repo.SetMany(ctx, map[string]string{siteKey: string(data)}, actorID); err != nil {
		return nil, err
	}
	adminAudit(ctx, s.audit, actorID, model.AdminAuditSettingsSite, model.AdminAuditTargetSettings, 0, map[string]any{"name": v.Name, "english_name": v.EnglishName, "theme": v.Theme, "indexable": v.Indexable})
	return v, nil
}
