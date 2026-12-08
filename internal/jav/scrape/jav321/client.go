// Package jav321 reads movie metadata from jp.jav321.com. The site answers a
// POST /search (form field "sn") with the detail page itself, so one request
// yields actresses, maker, genres, release date and runtime.
package jav321

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"github.com/PuerkitoBio/goquery"

	"javboss/internal/jav/scrape/internal/ratelimit"
	"javboss/internal/jav/scrape/metadata"
)

const (
	jav321BaseURL  = "https://jp.jav321.com"
	jav321Interval = 1500 * time.Millisecond
	jav321Timeout  = 30 * time.Second
	userAgent      = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

// Client retrieves metadata from JAV321.
type Client struct {
	httpClient *http.Client
	limiter    *ratelimit.Limiter
	baseURL    string
}

// New creates a provider using the supplied non-nil HTTP client.
func New(httpClient *http.Client) *Client {
	return &Client{httpClient: httpClient, limiter: ratelimit.New(jav321Interval), baseURL: jav321BaseURL}
}

// OriginURL exposes the site the availability panel probes for this provider.
func (c *Client) OriginURL() string { return c.baseURL }

// LookupJavByCode fetches metadata for a given code.
func (c *Client) LookupJavByCode(ctx context.Context, code string) (*metadata.JavInfo, error) {
	code = strings.TrimSpace(code)
	if code == "" {
		return nil, metadata.ErrNotFound
	}
	ctx, cancel := context.WithTimeout(ctx, jav321Timeout)
	defer cancel()

	body, err := c.search(ctx, code)
	if err != nil {
		return nil, err
	}
	info := parseDetail(body, code)
	if info == nil {
		return nil, metadata.ErrNotFound
	}
	return info, nil
}

func (c *Client) search(ctx context.Context, code string) ([]byte, error) {
	if err := c.limiter.Wait(ctx); err != nil {
		return nil, err
	}
	form := url.Values{"sn": {code}}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+"/search", strings.NewReader(form.Encode()))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("User-Agent", userAgent)

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("jav321: request %s: %w", code, err)
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("jav321: %s status %d", code, resp.StatusCode)
	}
	return io.ReadAll(io.LimitReader(resp.Body, 8<<20))
}

var (
	anchorPattern = regexp.MustCompile(`(?s)<a[^>]*>(.*?)</a>`)
	tagPattern    = regexp.MustCompile(`<[^>]+>`)
	durationNum   = regexp.MustCompile(`(\d+)`)
)

func fieldPattern(label string) *regexp.Regexp {
	return regexp.MustCompile(`(?s)<b>\s*` + label + `\s*</b>\s*[:：]?\s*(.*?)<br`)
}

func parseDetail(body []byte, code string) *metadata.JavInfo {
	doc, err := goquery.NewDocumentFromReader(strings.NewReader(string(body)))
	if err != nil {
		return nil
	}
	heading := doc.Find(".panel-heading h3").First()
	if heading.Length() == 0 {
		return nil
	}
	subtitle := strings.TrimSpace(heading.Find("small").Text())
	title := strings.TrimSpace(strings.TrimSuffix(heading.Text(), subtitle))
	if title == "" {
		return nil
	}

	found, ok := fieldValue(body, "品番")
	if !ok || found == "" {
		found = firstField(subtitle)
	}
	if !sameCode(found, code) {
		return nil
	}

	info := &metadata.JavInfo{
		Title:    cleanText(title),
		Code:     strings.ToUpper(strings.TrimSpace(code)),
		Provider: metadata.ProviderJav321,
	}

	info.Actors = anchorTexts(body, "出演者")
	info.Tags = anchorTexts(body, "ジャンル")
	if maker := anchorTexts(body, "メーカー"); len(maker) > 0 {
		info.Studio = maker[0]
	}
	if series := anchorTexts(body, "シリーズ"); len(series) > 0 {
		info.Series = series[0]
	}
	if release, ok := fieldValue(body, "配信開始日"); ok {
		info.ReleaseUnix = parseDate(release)
	}
	if runtime, ok := fieldValue(body, "収録時間"); ok {
		if match := durationNum.FindStringSubmatch(runtime); match != nil {
			info.DurationMin = atoi(match[1])
		}
	}
	info.CoverURL = coverURL(doc)
	return info
}

func coverURL(doc *goquery.Document) string {
	var result string
	doc.Find("img.img-responsive").EachWithBreak(func(_ int, s *goquery.Selection) bool {
		src, ok := s.Attr("src")
		if !ok || strings.TrimSpace(src) == "" {
			return true
		}
		result = strings.TrimSpace(src)
		return false
	})
	if result == "" {
		return ""
	}
	// DMM serves a small package image (ps) next to the full one (pl).
	return strings.Replace(result, "ps.jpg", "pl.jpg", 1)
}

func fieldValue(body []byte, label string) (string, bool) {
	match := fieldPattern(label).FindSubmatch(body)
	if match == nil {
		return "", false
	}
	return stripTags(string(match[1])), true
}

func anchorTexts(body []byte, label string) []string {
	match := fieldPattern(label).FindSubmatch(body)
	if match == nil {
		return nil
	}
	var out []string
	for _, anchor := range anchorPattern.FindAllSubmatch(match[1], -1) {
		if name := cleanText(stripTags(string(anchor[1]))); name != "" {
			out = append(out, name)
		}
	}
	return out
}

func stripTags(value string) string {
	value = tagPattern.ReplaceAllString(value, " ")
	value = strings.ReplaceAll(value, "&nbsp;", " ")
	return strings.TrimSpace(strings.Join(strings.Fields(value), " "))
}

// firstField reads the leading token of the "ipx-228 岬ななみ" subtitle.
func firstField(subtitle string) string {
	fields := strings.Fields(subtitle)
	if len(fields) == 0 {
		return ""
	}
	return fields[0]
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
	return strings.TrimSpace(strings.ReplaceAll(value, "\u3000", " "))
}
