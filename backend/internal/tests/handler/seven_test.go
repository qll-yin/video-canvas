package handler_test

import (
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"

	"video-canvas/internal/handler"
	"video-canvas/internal/service"
)

func TestSevenHandlers(t *testing.T) {
	h := &handler.SevenHandler{Service: &service.SevenService{Config: service.SevenConfig{Secret: "never-return", Origin: "https://ai.example.org"}}}
	for _, tc := range []struct {
		run    gin.HandlerFunc
		body   string
		status int
	}{
		{h.UpdateConnection, "{", 400}, {h.UpdateConnection, `{"origin":"https://bad.test/path","enabled":true}`, 400}, {h.UpdateRate, "{}", 400}, {h.UpdateRate, `{"expected":100,"unit_credits":0}`, 400}, {h.Config, "", 200}, {h.Login, "{}", 400}, {h.Bind, "{}", 400}, {h.Buy, "{}", 400}, {h.Configure, "{", 400}, {h.Configure, `{"amount":-1}`, 400},
	} {
		w := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(w)
		c.Request = httptest.NewRequest("POST", "/", strings.NewReader(tc.body))
		tc.run(c)
		if w.Code != tc.status || strings.Contains(w.Body.String(), "never-return") || (tc.status == 400 && !strings.Contains(w.Body.String(), `"code":10001`)) {
			t.Fatal(w.Code, w.Body.String())
		}
	}
}
