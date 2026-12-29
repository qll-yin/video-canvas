package handler_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"video-canvas/internal/pkg/errcode"
)

func TestSiteSettings(t *testing.T) {
	env := newUAEnv(t)
	const path = "/api/v1/admin/settings/site"
	env.do("GET", path, nil, uaNormal).want(t, 403, errcode.ErrForbidden.Code)
	env.do("GET", path, nil, uaAdmin).want(t, 200, 0)
	body := map[string]any{"name": "新站", "english_name": "Studio One", "seo_title": "</title><script>alert(1)</script>", "theme": "dark", "brand_color": "#51d4e0", "indexable": true, "url": "https://video.example.com/", "share_image": "/files/poster.jpg", "secret": "unpublished"}
	env.do("PUT", path, body, uaAdmin).want(t, 403, errcode.ErrForbidden.Code)
	env.do("PUT", path, body, uaSuper).want(t, 200, 0)
	r := env.do("GET", "/api/v1/site", nil, 0)
	r.want(t, 200, 0)
	if strings.Contains(r.Raw, "unpublished") || !strings.Contains(r.Raw, "新站") || !strings.Contains(r.Raw, "Studio One") {
		t.Fatal(r.Raw)
	}
	for _, public := range []string{"0", "1"} {
		req := httptest.NewRequest(http.MethodGet, "/api/v1/site/head", nil)
		req.Header.Set("X-Site-Public", public)
		w := httptest.NewRecorder()
		env.engine.ServeHTTP(w, req)
		html := w.Body.String()
		if w.Code != 200 || strings.Contains(html, "<script>alert") || !strings.Contains(html, "&lt;/title&gt;") || strings.Contains(html, "noindex") != (public == "0") || !strings.Contains(html, "https://video.example.com/files/poster.jpg") {
			t.Fatal(html)
		}
	}
}
