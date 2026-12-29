package service_test

import (
	"context"
	"errors"
	"testing"

	"video-canvas/internal/model"
	"video-canvas/internal/pkg/errcode"
	. "video-canvas/internal/service"
)

func TestSiteDefaultsAndWrite(t *testing.T) {
	ctx := context.Background()
	repo, audit := newFakeSettingsRepo(), &fakeAudit{}
	svc := NewSettingsService(repo, audit)
	v, err := svc.Site(ctx)
	if err != nil || v.Name != "开场有戏" || !v.Signature || v.Theme != "dark" {
		t.Fatalf("%+v %v", v, err)
	}
	for _, mutate := range []func(*model.SiteSettings){
		func(x *model.SiteSettings) { x.Name = " " }, func(x *model.SiteSettings) { x.Theme = "red" }, func(x *model.SiteSettings) { x.BrandColor = "url(x)" }, func(x *model.SiteSettings) { x.Logo = "//example.net/x" }, func(x *model.SiteSettings) { x.ShareImage = "javascript:alert(1)" }, func(x *model.SiteSettings) { x.URL = "https://a.com/x" }, func(x *model.SiteSettings) { x.Favicon = "/files/../admin" },
	} {
		bad := *v
		mutate(&bad)
		if _, e := svc.UpdateSite(ctx, 9, &bad); codeOf(e) != errcode.ErrInvalidParams.Code {
			t.Fatal(bad, e)
		}
	}
	v.Name = " 新名字 "
	v.Signature = false
	if _, err = svc.UpdateSite(ctx, 9, v); err != nil {
		t.Fatal(err)
	}
	got, err := svc.Site(ctx)
	if err != nil || got.Name != "新名字" || got.Signature || repo.by != 9 || len(audit.actions()) != 1 {
		t.Fatal(got, err)
	}
	repo.getErr = errBoom
	if _, e := svc.Site(ctx); !errors.Is(e, errBoom) {
		t.Fatal(e)
	}
}
