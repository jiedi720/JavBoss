package javdb

import (
	"context"
	"crypto/tls"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"javboss/internal/common/logging"
	"javboss/internal/jav/scrape/internal/htmlutil"
	"javboss/internal/jav/scrape/metadata"
	"javboss/internal/util"

	"golang.org/x/net/html"
)

func (p *JavDBClient) fetchJavDBDetailByCode(ctx context.Context, code string) (*html.Node, string, error) {
	searchURL := javDBSearchURL(p.BaseURL(), code)
	searchDoc, status, err := p.fetchJavDBHTML(ctx, searchURL, p.BaseURL())
	if err != nil {
		return nil, "", err
	}
	if status == http.StatusNotFound || searchDoc == nil {
		return nil, "", metadata.ErrNotFound
	}

	detailURL := findJavDBSearchResultURL(searchDoc, code, searchURL)
	if detailURL == "" {
		return nil, "", metadata.ErrNotFound
	}

	detailDoc, status, err := p.fetchJavDBHTML(ctx, detailURL, searchURL)
	if err != nil {
		return nil, "", err
	}
	if status == http.StatusNotFound || detailDoc == nil {
		return nil, "", metadata.ErrNotFound
	}
	return detailDoc, detailURL, nil
}

var errJavDBLoginWall = errors.New("javdb login wall")

// fetchJavDBHTML 默认匿名请求（只带 over18），不给公开页面挂登录 Cookie；
// 只有匿名请求被跳到登录页时才用已配置的账号 Cookie 重试一次。
func (p *JavDBClient) fetchJavDBHTML(ctx context.Context, targetURL, referer string) (*html.Node, int, error) {
	doc, status, err := p.fetchJavDBHTMLOnce(ctx, targetURL, referer, false)
	if err == nil {
		return doc, status, nil
	}
	if !errors.Is(err, errJavDBLoginWall) {
		return nil, status, err
	}
	if activeCookie() == "" {
		return nil, status, fmt.Errorf("javdb: 需要登录但未配置 Cookie: %w", metadata.ErrAuthRequired)
	}
	doc, status, err = p.fetchJavDBHTMLOnce(ctx, targetURL, referer, true)
	if err == nil {
		return doc, status, nil
	}
	if errors.Is(err, errJavDBLoginWall) {
		return nil, status, fmt.Errorf("javdb: 保存的 Cookie 无效或已过期（仍被跳登录页）: %w", metadata.ErrAuthRequired)
	}
	return nil, status, err
}

func (p *JavDBClient) fetchJavDBHTMLOnce(ctx context.Context, targetURL, referer string, useCookie bool) (*html.Node, int, error) {
	req, err := buildJavDBRequest(ctx, targetURL, referer, useCookie)
	if err != nil {
		return nil, 0, err
	}

	logging.Info("javdb request: %s (cookie=%t)", targetURL, useCookie)
	resp, err := p.doJavDBRequest(req)
	if err != nil {
		return nil, 0, err
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, resp.StatusCode, err
	}

	logging.Info("javdb response status: %s, length: %d bytes", resp.Status, len(body))
	if resp.StatusCode == http.StatusNotFound {
		return nil, resp.StatusCode, nil
	}
	if resp.StatusCode != http.StatusOK {
		return nil, resp.StatusCode, fmt.Errorf("javdb: http %d", resp.StatusCode)
	}

	doc, err := htmlutil.ParseHTMLDocument(body)
	if err != nil {
		return nil, resp.StatusCode, fmt.Errorf("javdb: parse html: %w", err)
	}
	if isJavDBLoginPage(doc) {
		return nil, resp.StatusCode, errJavDBLoginWall
	}
	return doc, resp.StatusCode, nil
}

// isJavDBLoginPage recognises the login shell javdb serves to signed-out
// browsers; its <title> is "登入 | JavDB".
func isJavDBLoginPage(doc *html.Node) bool {
	if doc == nil {
		return false
	}
	title := strings.ToLower(strings.TrimSpace(htmlutil.DocumentSelection(doc).Find("title").First().Text()))
	if title == "" {
		return false
	}
	return strings.Contains(title, "登入") || strings.Contains(title, "登录") || strings.Contains(title, "login") || strings.Contains(title, "sign in")
}

func (p *JavDBClient) doJavDBRequest(req *http.Request) (*http.Response, error) {
	if err := p.limiter.Wait(req.Context()); err != nil {
		return nil, err
	}
	return p.httpClient.Do(req)
}

// NewHTTPClient creates a fresh proxy-aware HTTP client with this site's transport settings.
func NewHTTPClient() *http.Client {
	return util.NewHTTPClientWithTransport(15*time.Second, func(t *http.Transport) {
		t.ForceAttemptHTTP2 = true
		t.TLSClientConfig = &tls.Config{
			MinVersion: tls.VersionTLS12,
			MaxVersion: tls.VersionTLS13,
			NextProtos: []string{"h2", "http/1.1"},
		}
		t.MaxIdleConns = 200
		t.MaxIdleConnsPerHost = 20
		t.MaxConnsPerHost = 50
	})
}

func buildJavDBRequest(ctx context.Context, targetURL, referer string, useCookie bool) (*http.Request, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, targetURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", javDBUserAgent)
	req.Header.Set("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")
	req.Header.Set("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.8")
	// 公开页面一律匿名请求，不把登录 Cookie 挂上去；只有匿名被跳登录页时才带账号 Cookie。
	cookie := "over18=1"
	if useCookie {
		if custom := activeCookie(); custom != "" {
			cookie = custom
			if !strings.Contains(cookie, "over18=") {
				cookie += "; over18=1"
			}
		}
	}
	req.Header.Set("Cookie", cookie)
	if referer != "" {
		req.Header.Set("Referer", referer)
	}
	return req, nil
}

// OriginURL identifies the origin used for availability checks.
func (p *JavDBClient) OriginURL() string { return p.BaseURL() }
