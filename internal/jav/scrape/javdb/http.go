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
	// javdb sometimes answers with its login wall for a few seconds when the
	// client has been hitting it quickly. It is transient, so retry once.
	if errors.Is(err, metadata.ErrAuthRequired) {
		wait := time.NewTimer(2 * time.Second)
		select {
		case <-ctx.Done():
			wait.Stop()
			return nil, "", ctx.Err()
		case <-wait.C:
		}
		searchDoc, status, err = p.fetchJavDBHTML(ctx, searchURL, p.BaseURL())
	}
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

func (p *JavDBClient) fetchJavDBHTML(ctx context.Context, targetURL, referer string) (*html.Node, int, error) {
	// 没有配置 JavDB Cookie 时匿名搜索只会被跳登录页；直接失败，不再向 javdb 发请求，
	// 避免后台补全/目录链接对同一个无效地址反复重试把账号或 IP 刷成异常。
	if activeCookie() == "" {
		return nil, 0, fmt.Errorf("javdb: 未配置 Cookie，跳过请求: %w", metadata.ErrAuthRequired)
	}
	req, err := buildJavDBRequest(ctx, targetURL, referer)
	if err != nil {
		return nil, 0, err
	}

	logging.Info("javdb request: %s", targetURL)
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
	// javdb.com answers anonymous search with its login page; reporting that as
	// "not found" hides the real reason (the account is missing).
	if isJavDBLoginPage(doc) {
		if activeCookie() != "" {
			return nil, resp.StatusCode, fmt.Errorf("javdb: 保存的 Cookie 无效或已过期（仍被跳登录页）: %w", metadata.ErrAuthRequired)
		}
		return nil, resp.StatusCode, fmt.Errorf("javdb: %w", metadata.ErrAuthRequired)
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

func buildJavDBRequest(ctx context.Context, targetURL, referer string) (*http.Request, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, targetURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", javDBUserAgent)
	req.Header.Set("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")
	req.Header.Set("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.8")
	// A signed-in cookie (settings or JAVDB_COOKIE) unlocks search; without it
	// javdb serves its login page and only the age gate cookie is sent.
	cookie := "over18=1"
	if custom := activeCookie(); custom != "" {
		cookie = custom
		if !strings.Contains(cookie, "over18=") {
			cookie += "; over18=1"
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
