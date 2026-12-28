package service_test

import (
	"testing"

	"video-canvas/internal/model"
	"video-canvas/internal/service"
)

func TestSevenConnectionOrigin(t *testing.T) {
	for _, s := range []string{"http://a.example.com", "https://127.0.0.1", "https://localhost", "https://user@a.example.com", "https://a.example.com?x=1", "https://*.example.com", "https://a.example.com/x", "https://a.example.com:65536", "https://a.example.com#x", "https://a.example.com\\evil", "https://a.example.com/../"} {
		if service.SevenOrigin(s) != "" {
			t.Errorf("accepted %s", s)
		}
	}
	if service.SevenOrigin("https://Ai.example.com:8443/") != "https://ai.example.com:8443" {
		t.Fatal("canonical origin")
	}
}
func TestSevenAutoLimit(t *testing.T) {
	p := model.SevenPolicy{Amount: 5, Threshold: 100, Daily: 10}
	for _, tc := range []struct {
		balance, spent int
		ok             bool
	}{{99, 5, true}, {100, 0, false}, {0, 6, false}, {0, 10, false}} {
		if service.SevenDue(p, tc.balance, tc.spent, 100) != tc.ok {
			t.Fatal(tc)
		}
	}
	for _, bad := range []model.SevenPolicy{{Amount: -1}, {Amount: 1, Threshold: 101, Daily: 2}, {Amount: 5, Daily: 3, Threshold: 1}, {Amount: 1, Threshold: 1, Daily: 999999999}} {
		if service.ValidSevenPolicy(bad, 100) {
			t.Fatal(bad)
		}
	}
}
