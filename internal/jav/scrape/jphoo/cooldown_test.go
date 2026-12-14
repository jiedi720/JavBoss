package jphoo

import (
	"context"
	"errors"
	"net/http"
	"testing"
	"time"

	"javboss/internal/jav/scrape/metadata"
)

// A throttle answer must not look like a missing movie, and it must pause the
// provider so the rest of a scrape walk does not keep hammering JPHoo.
func TestLookupDetectsRateLimits(t *testing.T) {
	for _, tc := range []struct {
		name, path, body string
		status           int
	}{
		{"http 429", "/zh-TW/basic-search", "", http.StatusTooManyRequests},
		{"search with form", "/zh-TW/basic-search", searchPage(`<p>搜尋訪問過於頻繁</p><p>請稍後再試。</p>`), http.StatusOK},
		{"work detail", "/zh-TW/works/123", `<title>作品暫時無法訪問 — jphoo</title>`, http.StatusOK},
		{"english cast", "/en/works/123", `<title>Title temporarily inaccessible — jphoo</title>`, http.StatusOK},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p := testClient(func(req *http.Request) (*http.Response, error) {
				if req.URL.Path == tc.path {
					return response(req, tc.body, tc.status), nil
				}
				switch req.URL.Path {
				case "/zh-TW/basic-search":
					return response(req, searchPage(resultLink("123", "MUM-047")), http.StatusOK), nil
				case "/zh-TW/works/123":
					return response(req, fixture(t), http.StatusOK), nil
				default:
					t.Errorf("unexpected request: %s", req.URL)
					return nil, nil
				}
			})
			info, err := p.LookupJavByCode(context.Background(), "MUM-047")
			if info != nil || !errors.Is(err, ErrRateLimited) || errors.Is(err, ErrCooldown) || errors.Is(err, metadata.ErrNotFound) {
				t.Fatalf("info=%+v err=%v, want rate limit", info, err)
			}
			if !p.InCooldown() {
				t.Fatal("rate limit did not start a cooldown")
			}
		})
	}
}

// While the cooldown runs, lookups answer ErrCooldown without any request; once
// it expires the provider is used again.
func TestCooldownSkipsRequestsUntilExpired(t *testing.T) {
	requests := 0
	p := testClient(func(req *http.Request) (*http.Response, error) {
		requests++
		if requests == 1 {
			return response(req, "", http.StatusTooManyRequests), nil
		}
		return response(req, searchPage(""), http.StatusOK), nil
	})
	if _, err := p.LookupJavByCode(context.Background(), "120326_100"); !errors.Is(err, ErrRateLimited) {
		t.Fatalf("first lookup err = %v, want rate limit", err)
	}
	if _, err := p.LookupJavByCode(context.Background(), "FC2-PPV-123"); !errors.Is(err, ErrCooldown) || errors.Is(err, ErrRateLimited) || requests != 1 {
		t.Fatalf("during cooldown: err=%v requests=%d", err, requests)
	}
	if _, err := p.LookupMovieURLByCode(context.Background(), "FC2-PPV-123"); !errors.Is(err, ErrCooldown) || requests != 1 {
		t.Fatalf("during cooldown (url lookup): err=%v requests=%d", err, requests)
	}
	// Hidden expiry: the cooldown is spent, so the next lookup reaches the host.
	p.cooldownUntil = time.Now().Add(-time.Second)
	if p.InCooldown() {
		t.Fatal("expired cooldown still reported")
	}
	if _, err := p.LookupJavByCode(context.Background(), "120326_100"); !errors.Is(err, metadata.ErrNotFound) || requests != 2 {
		t.Fatalf("after cooldown: err=%v requests=%d", err, requests)
	}
}

// A rate limit during the search must also stop the detail and cast requests of
// the same lookup instead of fetching the rest of the page.
func TestRateLimitedSearchStopsFollowupRequests(t *testing.T) {
	var paths []string
	p := testClient(func(req *http.Request) (*http.Response, error) {
		paths = append(paths, req.URL.Path)
		return response(req, searchPage(`<p>訪問過於頻繁</p>`), http.StatusOK), nil
	})
	if _, err := p.LookupJavByCode(context.Background(), "MUM-047"); !errors.Is(err, ErrRateLimited) {
		t.Fatalf("err = %v, want rate limit", err)
	}
	if len(paths) != 1 || paths[0] != "/zh-TW/basic-search" {
		t.Fatalf("requests = %v, want only the search page", paths)
	}
}
