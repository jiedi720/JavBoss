// Package faleno reads work pages from faleno.jp, the studio site behind the
// FALENO family labels (FALENO, FALENO Star, Mary Gold, Jimmy).
//
// Every work is served as https://faleno.jp/top/works/<slug>/ where the slug is
// the code with separators removed (FNS-259 -> fns259). The page only carries
// title, actresses, runtime and release date; there is no package image, so the
// cover comes from the FANZA mono artwork referenced by the page's buy link.
//
// The host sits behind a shared-hosting WAF that answers 403 as soon as it sees
// a burst of requests, so requests are spaced out and a 403 gets one long
// back-off retry instead of failing immediately.
package faleno

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/PuerkitoBio/goquery"

	"javboss/internal/jav/scrape/internal/ratelimit"
	"javboss/internal/jav/scrape/metadata"
)

const (
	baseURL   = "https://faleno.jp"
	interval  = 10 * time.Second
	timeout   = 60 * time.Second
	backoff   = 45 * time.Second
	userAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
	studio    = "FALENO"
)

// Client fetches FALENO work pages.
type Client struct {
	httpClient *http.Client
	limiter    *ratelimit.Limiter
	baseURL    string
}

// New builds a provider on top of the supplied HTTP client.
func New(httpClient *http.Client) *Client {
	return &Client{httpClient: httpClient, limiter: ratelimit.New(interval), baseURL: baseURL}
}

// OriginURL exposes the site used by the availability panel.
func (c *Client) OriginURL() string { return c.baseURL }

// LookupJavByCode resolves one work such as FNS-259 or FSDSS-120.
func (c *Client) LookupJavByCode(ctx context.Context, code string) (*metadata.JavInfo, error) {
	normalized, slug := normalizeCode(code)
	if slug == "" {
		return nil, metadata.ErrNotFound
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	body, err := c.fetch(ctx, slug)
	if err != nil {
		return nil, err
	}
	info := parseDetail(body, normalized, slug)
	if info == nil {
		return nil, metadata.ErrNotFound
	}
	info.Provider = metadata.ProviderFaleno
	return info, nil
}

// LookupMovieURLByCode returns the official work page for the code.
func (c *Client) LookupMovieURLByCode(_ context.Context, code string) (string, error) {
	_, slug := normalizeCode(code)
	if slug == "" {
		return "", metadata.ErrNotFound
	}
	return c.baseURL + "/top/works/" + slug + "/", nil
}

var codePattern = regexp.MustCompile(`^([A-Z]{2,7})[-_ ]?(\d{2,5})$`)

// normalizeCode turns any stored spelling into the display code (FNS-259) and
// the URL slug (fns259).
func normalizeCode(code string) (string, string) {
	clean := strings.ToUpper(strings.TrimSpace(code))
	clean = strings.ReplaceAll(clean, "　", " ")
	clean = strings.Trim(strings.TrimSpace(clean), "-_")
	match := codePattern.FindStringSubmatch(clean)
	if match == nil {
		return "", ""
	}
	prefix, digits := match[1], match[2]
	return prefix + "-" + digits, strings.ToLower(prefix + digits)
}

func (c *Client) fetch(ctx context.Context, slug string) ([]byte, error) {
	for attempt := 0; attempt < 2; attempt++ {
		if err := c.limiter.Wait(ctx); err != nil {
			return nil, err
		}
		body, status, err := c.get(ctx, slug)
		if err != nil {
			return nil, err
		}
		if status == http.StatusOK {
			return body, nil
		}
		if status == http.StatusForbidden || status == http.StatusTooManyRequests {
			if attempt == 0 {
				select {
				case <-ctx.Done():
					return nil, ctx.Err()
				case <-time.After(backoff):
				}
				continue
			}
		}
		return nil, fmt.Errorf("faleno: %s status %d", slug, status)
	}
	return nil, fmt.Errorf("faleno: %s blocked", slug)
}

func (c *Client) get(ctx context.Context, slug string) ([]byte, int, error) {
	url := c.baseURL + "/top/works/" + slug + "/"
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, 0, err
	}
	req.Header.Set("User-Agent", userAgent)
	req.Header.Set("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")
	req.Header.Set("Accept-Language", "ja,en;q=0.9")
	req.Header.Set("Referer", c.baseURL+"/top/")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, 0, fmt.Errorf("faleno: request %s: %w", slug, err)
	}
	defer func() { _ = resp.Body.Close() }()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	if err != nil {
		return nil, resp.StatusCode, err
	}
	return body, resp.StatusCode, nil
}

var fanzaCidPattern = regexp.MustCompile(`cid=([a-z0-9]+)`)

func parseDetail(body []byte, code, slug string) *metadata.JavInfo {
	doc, err := goquery.NewDocumentFromReader(bytes.NewReader(body))
	if err != nil {
		return nil
	}
	title := strings.TrimSpace(doc.Find("h1").First().Text())
	if title == "" {
		return nil
	}
	title = strings.TrimSpace(strings.SplitN(title, "|", 2)[0])
	if strings.Contains(title, "403 Forbidden") {
		return nil
	}

	fields := map[string]string{}
	doc.Find(".box_works01_list li").Each(func(_ int, sel *goquery.Selection) {
		label := strings.TrimSpace(sel.Find("span").First().Text())
		value := strings.TrimSpace(sel.Find("p").First().Text())
		if label != "" && value != "" {
			fields[label] = value
		}
	})

	actors := splitNames(fields["出演女優"])
	title = stripActressSuffix(title, actors)

	info := &metadata.JavInfo{
		Code:        code,
		Title:       title,
		Studio:      studio,
		Actors:      actors,
		ReleaseUnix: firstDate(parseDate(fields["発売日"]), parseDate(fields["配信日"])),
		Description: strings.TrimSpace(doc.Find(".box_works01_text p").First().Text()),
		DurationMin: parseMinutes(fields["収録時間"]),
		CoverURL:    coverURL(doc, slug),
	}
	if len(actors) == 0 && info.Title == "" {
		return nil
	}
	return info
}

// coverURL prefers the FANZA artwork id printed on the buy link; the id already
// carries the mono prefix (1fns259), so it can be used as-is.
func coverURL(doc *goquery.Document, slug string) string {
	cid := ""
	doc.Find("a[href*='dmm.co.jp']").EachWithBreak(func(_ int, sel *goquery.Selection) bool {
		href, _ := sel.Attr("href")
		if match := fanzaCidPattern.FindStringSubmatch(href); match != nil {
			cid = match[1]
			return false
		}
		return true
	})
	if cid == "" {
		cid = "1" + slug
	}
	return "https://pics.dmm.co.jp/mono/movie/adult/" + cid + "/" + cid + "pl.jpg"
}

// splitNames handles the separators the site uses between co-stars.
func splitNames(value string) []string {
	value = strings.TrimSpace(value)
	if value == "" {
		return nil
	}
	parts := strings.FieldsFunc(value, func(r rune) bool {
		switch r {
		case '/', '、', ',', '，', '・', '\n', '\t', '　':
			return true
		}
		return false
	})
	out := make([]string, 0, len(parts))
	seen := map[string]struct{}{}
	for _, part := range parts {
		name := strings.TrimSpace(part)
		if name == "" {
			continue
		}
		if _, ok := seen[name]; ok {
			continue
		}
		seen[name] = struct{}{}
		out = append(out, name)
	}
	return out
}

// stripActressSuffix removes the trailing performer names the studio appends to
// the headline ("タイトル 女優名").
func stripActressSuffix(title string, actors []string) string {
	trimmed := strings.TrimSpace(title)
	for _, actor := range actors {
		if actor == "" {
			continue
		}
		for _, sep := range []string{" ", "　"} {
			suffix := sep + actor
			if strings.HasSuffix(trimmed, suffix) && len(trimmed) > len(suffix) {
				trimmed = strings.TrimSpace(strings.TrimSuffix(trimmed, suffix))
				return trimmed
			}
		}
	}
	return trimmed
}

var minutesPattern = regexp.MustCompile(`(\d{1,3})`)

func parseMinutes(value string) int {
	match := minutesPattern.FindStringSubmatch(value)
	if match == nil {
		return 0
	}
	minutes, err := strconv.Atoi(match[1])
	if err != nil || minutes <= 0 || minutes > 600 {
		return 0
	}
	return minutes
}

var datePattern = regexp.MustCompile(`(\d{4})[/-](\d{1,2})[/-](\d{1,2})`)

func parseDate(value string) int64 {
	match := datePattern.FindStringSubmatch(value)
	if match == nil {
		return 0
	}
	year, _ := strconv.Atoi(match[1])
	month, _ := strconv.Atoi(match[2])
	day, _ := strconv.Atoi(match[3])
	if year < 1990 || month < 1 || month > 12 || day < 1 || day > 31 {
		return 0
	}
	return time.Date(year, time.Month(month), day, 0, 0, 0, 0, time.UTC).Unix()
}

func firstDate(values ...int64) int64 {
	for _, value := range values {
		if value != 0 {
			return value
		}
	}
	return 0
}
