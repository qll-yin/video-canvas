package handler_test

import (
	"context"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"golang.org/x/crypto/bcrypt"

	"video-canvas/internal/handler"
	"video-canvas/internal/middleware"
	"video-canvas/internal/model"
	"video-canvas/internal/repository"
	"video-canvas/internal/service"
)

type connectionFixture struct {
	service.SevenStore
	repository.SevenTx
	raw string
}
type connectionAdmin struct {
	service.UserRepo
	user model.User
}

func (f *connectionFixture) WithTx(_ context.Context, fn func(repository.SevenTx) error) error {
	return fn(f)
}
func (f *connectionAdmin) GetByID(context.Context, uint64) (*model.User, error) {
	return &f.user, nil
}
func (f *connectionFixture) ReadConnection(context.Context, bool) (string, error) { return f.raw, nil }
func (f *connectionFixture) HasPending(context.Context) (bool, error)             { return false, nil }
func (f *connectionFixture) SaveConnection(_ context.Context, _ uint64, raw string, _ bool, _ []byte) error {
	f.raw = raw
	return nil
}

func TestSevenConnectionHandler(t *testing.T) {
	hash, err := bcrypt.GenerateFromPassword([]byte("owner"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	f := &connectionFixture{}
	admin := &connectionAdmin{user: model.User{Role: model.RoleSuperAdmin, Status: model.UserStatusActive, Password: string(hash)}}
	users := service.NewUserService(service.UserDeps{Repo: admin})
	h := handler.SevenHandler{Service: service.NewSevenDeployment(service.SevenConfig{}, f, users, "master-test")}
	req := `{"enabled":true,"origin":"https://ai.example.com","password":"owner","secret":"this-test-secret-is-at-least-32-characters"}`
	for _, tc := range []struct {
		fn       gin.HandlerFunc
		body     string
		status   int
		contains string
	}{
		{h.Config, "", 200, `"origin":""`},
		{h.Connection, "", 200, `"has_secret":false`},
		{h.UpdateConnection, strings.Replace(req, "owner", "wrong", 1), 400, `"code":10001`},
		{h.UpdateConnection, req, 200, `"has_secret":true`},
		{h.Connection, "", 200, `"revision":1`},
		{h.UpdateConnection, req, 400, `"code":10001`},
	} {
		w := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(w)
		c.Request = httptest.NewRequest("PUT", "/", strings.NewReader(tc.body))
		c.Set(middleware.CtxUserIDKey, uint(1))
		tc.fn(c)
		if w.Code != tc.status || !strings.Contains(w.Body.String(), tc.contains) || strings.Contains(w.Body.String(), "this-test-secret") || strings.Contains(w.Body.String(), "owner") {
			t.Fatalf("unexpected response: status %d, want %d and %s", w.Code, tc.status, tc.contains)
		}
	}
}
