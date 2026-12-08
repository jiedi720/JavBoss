package javdb

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"javboss/internal/jav/scrape/internal/htmlutil"
)

// CookieCheck reports what a javdb.com search actually returned for a cookie.
type CookieCheck struct {
	Configured bool   `json:"configured"`
	Login      bool   `json:"login"`
	LoggedIn   bool   `json:"logged_in"`
	HTTPStatus int    `json:"http_status"`
	ElapsedMS  int64  `json:"elapsed_ms"`
	Error      string `json:"error,omitempty"`
}

// CheckCookie performs one real search request with the given cookie so the
// settings page can tell the user whether it is accepted. An empty cookie is
// checked anonymously, which shows whether scraping currently works without one.
func CheckCookie(ctx context.Context, baseURL, cookie string) CookieCheck {
	cookie = strings.TrimSpace(cookie)
	result := CookieCheck{Configured: cookie != ""}

	base := strings.TrimSpace(baseURL)
	if base == "" {
		base = DefaultBaseURL
	}
	target := base + "/search?q=" + url.QueryEscape("SSIS-001") + "&f=all"
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		result.Error = err.Error()
		return result
	}
	req.Header.Set("User-Agent", javDBUserAgent)
	req.Header.Set("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")
	req.Header.Set("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.8")
	value := "over18=1"
	if cookie != "" {
		value = cookie
		if !strings.Contains(value, "over18=") {
			value += "; over18=1"
		}
	}
	req.Header.Set("Cookie", value)

	started := time.Now()
	resp, err := NewHTTPClient().Do(req)
	result.ElapsedMS = time.Since(started).Milliseconds()
	if err != nil {
		result.Error = err.Error()
		return result
	}
	defer func() { _ = resp.Body.Close() }()
	result.HTTPStatus = resp.StatusCode
	body, err := io.ReadAll(io.LimitReader(resp.Body, 2<<20))
	if err != nil {
		result.Error = err.Error()
		return result
	}
	doc, err := htmlutil.ParseHTMLDocument(body)
	if err != nil {
		result.Error = fmt.Sprintf("解析页面失败: %v", err)
		return result
	}
	result.Login = isJavDBLoginPage(doc)
	// javdb renders 登出/logout only for a signed-in session; anonymous pages
	// carry the 登入 links instead.
	page := string(body)
	result.LoggedIn = !result.Login && (strings.Contains(page, "logout") || strings.Contains(page, "登出"))
	return result
}
