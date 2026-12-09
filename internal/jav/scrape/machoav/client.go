// Package machoav reads cast (male performers included) from macho-av.net.
//
// The site sits behind a JavaScript anti-bot wall: requests without a valid
// wssplashchk cookie get a 12KB "please wait" page instead of the work. We keep
// the provider registered so it shows up in the availability panel and reads the
// page whenever the wall lets the request through (for example after the site
// relaxes the check or when a mirror without the wall is configured).
package machoav

import (
	"context"
	"crypto/tls"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"javboss/internal/jav/scrape/metadata"

	"github.com/PuerkitoBio/goquery"
)

// DefaultBaseURL is the official macho-av origin used without an override.
const DefaultBaseURL = "https://macho-av.net"

const maxResponseBytes = 4 << 20

var (
	castLineRe = regexp.MustCompile(`出演[：:]\s*(.+)`)
	wallHints  = []string{
		"One moment, please",
		"少々お待ちください",
		"リクエストが確認されるまでお待ちください",
		"Please wait while your request is being verified",
	}
)

// cookieValue holds the wssplashchk cookie the site hands out after its
// JavaScript check. Without it every request gets the "please wait" page.
var cookieValue atomic.Value

// SetCookie stores (or clears) the cookie used for every macho-av request.
func SetCookie(value string) {
	cookieValue.Store(strings.TrimSpace(value))
}

func currentCookie() string {
	if value, ok := cookieValue.Load().(string); ok {
		return value
	}
	return ""
}

// Client fetches one work page per code.
type Client struct {
	httpClient *http.Client
	mu         sync.RWMutex
	baseURL    string
}

// New creates a provider using the supplied non-nil HTTP client.
func New(httpClient *http.Client) *Client {
	// macho-av 的通行 cookie 和出口 IP 绑定：经应用里配置的代理出去会重新触发
	// 验证，所以这个源固定直连，忽略框架给的代理 transport。
	direct := &http.Transport{
		Proxy:              nil,
		ForceAttemptHTTP2:  false,
		DisableCompression: true,
		TLSClientConfig:    &tls.Config{MinVersion: tls.VersionTLS12},
	}
	if httpClient == nil {
		httpClient = &http.Client{Timeout: 20 * time.Second, Transport: direct}
	} else {
		httpClient.Transport = direct
	}
	return &Client{httpClient: httpClient}
}

// OriginURL reports the origin used for availability checks.
func (c *Client) OriginURL() string { return c.BaseURL() }

// BaseURL returns the configured origin, falling back to the default.
func (c *Client) BaseURL() string {
	c.mu.RLock()
	defer c.mu.RUnlock()
	if c.baseURL == "" {
		return DefaultBaseURL
	}
	return c.baseURL
}

// SetBaseURL replaces the origin; an empty value restores the default.
func (c *Client) SetBaseURL(raw string) {
	trimmed := strings.TrimRight(strings.TrimSpace(raw), "/")
	if trimmed != "" && !strings.HasPrefix(trimmed, "http://") && !strings.HasPrefix(trimmed, "https://") {
		trimmed = ""
	}
	c.mu.Lock()
	c.baseURL = trimmed
	c.mu.Unlock()
}

// LookupJavByCode returns the cast list of one work. Gender is not labelled on
// the page, so every name goes into Actors and MaleActors stays empty.
func (c *Client) LookupJavByCode(ctx context.Context, code string) (*metadata.JavInfo, error) {
	code = strings.TrimSpace(code)
	if code == "" {
		return nil, metadata.ErrNotFound
	}
	pageURL := fmt.Sprintf("%s/%s/", c.BaseURL(), strings.ToLower(code))
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, pageURL, nil)
	if err != nil {
		return nil, fmt.Errorf("machoav: build request: %w", err)
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
	req.Header.Set("Accept", "text/html,application/xhtml+xml")
	req.Header.Set("Accept-Language", "ja-JP,ja;q=0.9")
	// 有些调用方会带 gzip 能力但自己不解压，这里明确要原文。
	req.Header.Set("Accept-Encoding", "identity")
	if cookie := currentCookie(); cookie != "" {
		req.Header.Set("Cookie", cookie)
	}

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("machoav: request: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusNotFound {
		return nil, metadata.ErrNotFound
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("machoav: unexpected status %d", resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxResponseBytes))
	if err != nil {
		return nil, fmt.Errorf("machoav: read body: %w", err)
	}
	html := string(body)

	doc, err := goquery.NewDocumentFromReader(strings.NewReader(html))
	if err != nil {
		return nil, fmt.Errorf("machoav: parse page: %w", err)
	}

	info := &metadata.JavInfo{Code: code, Provider: metadata.ProviderMachoAV}
	if title := strings.TrimSpace(doc.Find("h1").First().Text()); title != "" {
		info.Title = strings.Join(strings.Fields(title), " ")
	}

	cast := castNames(doc)
	if len(cast) == 0 {
		// 页面结构变了或压缩没解开时，退回到纯文本匹配。
		cast = castNamesFromText(html)
	}
	if len(cast) == 0 {
		for _, hint := range wallHints {
			if strings.Contains(html, hint) {
				return nil, fmt.Errorf("machoav: blocked by the site's anti-bot challenge (cookie=%t bytes=%d)", currentCookie() != "", len(html))
			}
		}
		return nil, fmt.Errorf("machoav: no cast found for %s (cookie=%t bytes=%d)", code, currentCookie() != "", len(html))
	}
	info.Actors = cast
	return info, nil
}

// castNamesFromText strips tags and looks for the same 出演 line, so a markup
// change (or an odd encoding path) still yields the names.
func castNamesFromText(html string) []string {
	text := regexp.MustCompile(`<[^>]*>`).ReplaceAllString(html, "")
	text = strings.ReplaceAll(text, "&amp;", "&")
	match := castLineRe.FindStringSubmatch(text)
	if match == nil {
		return nil
	}
	var names []string
	for _, raw := range strings.FieldsFunc(match[1], func(r rune) bool {
		return r == '｜' || r == '|' || r == '、' || r == ','
	}) {
		name := strings.TrimSpace(raw)
		if name != "" {
			names = append(names, name)
		}
	}
	return names
}

// castNames reads the 出演：A｜B｜C line printed in the work summary.
func castNames(doc *goquery.Document) []string {
	var names []string
	seen := map[string]bool{}
	doc.Find("li, div, p, span, td").EachWithBreak(func(_ int, sel *goquery.Selection) bool {
		text := strings.TrimSpace(sel.Text())
		if len(text) > 400 {
			return true
		}
		match := castLineRe.FindStringSubmatch(text)
		if match == nil {
			return true
		}
		for _, raw := range strings.FieldsFunc(match[1], func(r rune) bool {
			return r == '｜' || r == '|' || r == '、' || r == ','
		}) {
			name := strings.TrimSpace(raw)
			if name == "" || seen[name] {
				continue
			}
			seen[name] = true
			names = append(names, name)
		}
		return false
	})
	return names
}
