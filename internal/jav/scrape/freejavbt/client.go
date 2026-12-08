// Package freejavbt reads movie metadata from freejavbt.com. The site renders a
// localised detail page per code whose meta description carries the code, title,
// release date, leading actresses, runtime and theme tags, which keeps parsing
// independent of their card markup.
package freejavbt

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strings"
	"time"

	"javboss/internal/jav/scrape/internal/ratelimit"
	"javboss/internal/jav/scrape/metadata"
)

const (
	freejavbtBaseURL  = "https://freejavbt.com"
	freejavbtInterval = 1500 * time.Millisecond
	freejavbtTimeout  = 30 * time.Second
	freejavbtUA       = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

// Client retrieves metadata from freejavbt.
type Client struct {
	httpClient *http.Client
	limiter    *ratelimit.Limiter
	baseURL    string
}

// New creates a provider using the supplied non-nil HTTP client.
func New(httpClient *http.Client) *Client {
	return &Client{httpClient: httpClient, limiter: ratelimit.New(freejavbtInterval), baseURL: freejavbtBaseURL}
}

// OriginURL exposes the site the availability panel probes for this provider.
func (c *Client) OriginURL() string { return c.baseURL }

// LookupJavByCode fetches metadata for a given code.
func (c *Client) LookupJavByCode(ctx context.Context, code string) (*metadata.JavInfo, error) {
	code = strings.TrimSpace(code)
	if code == "" {
		return nil, metadata.ErrNotFound
	}
	ctx, cancel := context.WithTimeout(ctx, freejavbtTimeout)
	defer cancel()

	body, err := c.fetch(ctx, code)
	if err != nil {
		return nil, err
	}
	info := parseDetail(body, code)
	if info == nil {
		return nil, metadata.ErrNotFound
	}
	return info, nil
}

func (c *Client) fetch(ctx context.Context, code string) ([]byte, error) {
	if err := c.limiter.Wait(ctx); err != nil {
		return nil, err
	}
	url := c.baseURL + "/zh/" + strings.ToUpper(strings.TrimSpace(code))
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", freejavbtUA)
	req.Header.Set("Cookie", "over18=1")
	req.Header.Set("Accept-Language", "zh-CN,zh;q=0.9")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("freejavbt: request %s: %w", code, err)
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("freejavbt: %s status %d", code, resp.StatusCode)
	}
	return io.ReadAll(io.LimitReader(resp.Body, 8<<20))
}

var (
	metaDescPattern  = regexp.MustCompile(`(?i)<meta\s+name=["']description["']\s+content=["']([^"']*)["']`)
	metaImagePattern = regexp.MustCompile(`(?i)<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']`)
	codeField        = regexp.MustCompile(`影片番号为([^，,]+)`)
	titleField       = regexp.MustCompile(`影片名是([^，,]+)`)
	dateField        = regexp.MustCompile(`发[佈布]日期为(\d{4}-\d{2}-\d{2})`)
	actorField       = regexp.MustCompile(`主演女[优優]是([^，,]+)`)
	runtimeField     = regexp.MustCompile(`影片[时時]长(\d+)\s*分[钟鐘]`)
	tagField         = regexp.MustCompile(`主[题題]为([^。]+)`)
	splitPattern     = regexp.MustCompile(`[、,，/]`)
)

func parseDetail(body []byte, code string) *metadata.JavInfo {
	description := ""
	if match := metaDescPattern.FindSubmatch(body); match != nil {
		description = cleanText(string(match[1]))
	}
	if description == "" {
		return nil
	}

	found := ""
	if match := codeField.FindStringSubmatch(description); match != nil {
		found = cleanText(match[1])
	}
	if !sameCode(found, code) {
		return nil
	}

	title := ""
	if match := titleField.FindStringSubmatch(description); match != nil {
		title = cleanText(match[1])
	}
	if title == "" {
		return nil
	}

	info := &metadata.JavInfo{
		Title:    title,
		Code:     strings.ToUpper(strings.TrimSpace(code)),
		Provider: metadata.ProviderFreeJavBT,
	}
	if match := dateField.FindStringSubmatch(description); match != nil {
		info.ReleaseUnix = parseDate(match[1])
	}
	if match := actorField.FindStringSubmatch(description); match != nil {
		info.Actors = splitList(match[1])
	}
	if match := runtimeField.FindStringSubmatch(description); match != nil {
		info.DurationMin = atoi(match[1])
	}
	if match := tagField.FindStringSubmatch(description); match != nil {
		info.Tags = splitList(match[1])
	}
	if match := metaImagePattern.FindSubmatch(body); match != nil {
		info.CoverURL = strings.TrimSpace(string(match[1]))
	}
	return info
}

func splitList(value string) []string {
	var out []string
	for _, item := range splitPattern.Split(value, -1) {
		if name := cleanText(item); name != "" {
			out = append(out, name)
		}
	}
	return out
}

func sameCode(left, right string) bool {
	normalize := func(value string) string {
		value = strings.ToLower(strings.TrimSpace(value))
		return strings.NewReplacer("-", "", "_", "", " ", "").Replace(value)
	}
	return normalize(left) == normalize(right)
}

func parseDate(value string) int64 {
	value = strings.TrimSpace(value)
	if len(value) < 10 {
		return 0
	}
	parsed, err := time.Parse("2006-01-02", value[:10])
	if err != nil {
		return 0
	}
	return parsed.Unix()
}

func atoi(value string) int {
	result := 0
	for _, r := range value {
		if r < '0' || r > '9' {
			break
		}
		result = result*10 + int(r-'0')
	}
	return result
}

func cleanText(value string) string {
	return strings.TrimSpace(strings.Join(strings.Fields(value), " "))
}
