// Package caribbeancom reads Caribbeancom movie metadata. The site serves its
// detail pages in EUC-JP with microdata (itemprop) markup, so the parser reads
// the h1 title plus the itemprop fields instead of chasing layout classes.
package caribbeancom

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
	"golang.org/x/text/encoding/japanese"
	"golang.org/x/text/transform"

	"javboss/internal/jav/scrape/internal/ratelimit"
	"javboss/internal/jav/scrape/metadata"
)

const (
	baseURL   = "https://www.caribbeancom.com"
	interval  = 1500 * time.Millisecond
	timeout   = 30 * time.Second
	userAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

// Client fetches Caribbeancom detail pages.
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

// LookupJavByCode resolves one movie by its Caribbean code (040820-001).
func (c *Client) LookupJavByCode(ctx context.Context, code string) (*metadata.JavInfo, error) {
	normalized := normalizeCode(code)
	if normalized == "" {
		return nil, metadata.ErrNotFound
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	body, err := c.fetch(ctx, normalized)
	if err != nil {
		return nil, err
	}
	info := parseDetail(body, normalized)
	if info == nil {
		return nil, metadata.ErrNotFound
	}
	info.Provider = metadata.ProviderCaribbeancom
	return info, nil
}

var (
	dateCodePattern = regexp.MustCompile(`^(\d{6})[-_](\d{2,3})$`)
	nSeriesPattern  = regexp.MustCompile(`^N\d{3,5}$`)
)

// normalizeCode converts any stored spelling (carib-040820-001, 040820_001)
// into the movie id used in the site URL.
func normalizeCode(code string) string {
	clean := strings.ToUpper(strings.TrimSpace(code))
	clean = strings.TrimPrefix(clean, "CARIBBEANCOM")
	clean = strings.TrimPrefix(clean, "CARIB")
	clean = strings.Trim(strings.TrimSpace(clean), "-_")
	if match := dateCodePattern.FindStringSubmatch(clean); match != nil {
		return match[1] + "-" + match[2]
	}
	if nSeriesPattern.MatchString(clean) {
		return strings.ToLower(clean)
	}
	return ""
}

func (c *Client) fetch(ctx context.Context, id string) ([]byte, error) {
	if err := c.limiter.Wait(ctx); err != nil {
		return nil, err
	}
	url := c.baseURL + "/moviepages/" + id + "/index.html"
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", userAgent)
	req.Header.Set("Accept-Language", "ja-JP,ja;q=0.9")
	req.Header.Set("Cookie", "age_check_done=1")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("caribbeancom: request %s: %w", id, err)
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("caribbeancom: %s status %d", id, resp.StatusCode)
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	if err != nil {
		return nil, err
	}
	decoded, _, err := transform.Bytes(japanese.EUCJP.NewDecoder(), raw)
	if err != nil {
		return raw, nil
	}
	return decoded, nil
}

func parseDetail(body []byte, code string) *metadata.JavInfo {
	doc, err := goquery.NewDocumentFromReader(bytes.NewReader(body))
	if err != nil {
		return nil
	}
	title := strings.TrimSpace(doc.Find(".movie-info h1").First().Text())
	if title == "" {
		return nil
	}
	uncensored := true
	info := &metadata.JavInfo{
		Code:         code,
		Title:        title,
		Studio:       "カリビアンコム",
		IsUncensored: &uncensored,
		ReleaseUnix:  firstDate(parseRelease(doc), codeDate(code)),
		DurationMin:  parseDuration(strings.TrimSpace(doc.Find(".movie-info [itemprop='duration']").First().Text())),
		CoverURL:     baseURL + "/moviepages/" + code + "/images/l_l.jpg",
	}
	doc.Find(".movie-info [itemprop='actor']").Each(func(_ int, sel *goquery.Selection) {
		if name := strings.TrimSpace(sel.Text()); name != "" {
			info.Actors = append(info.Actors, name)
		}
	})
	doc.Find(".movie-info [itemprop='genre']").Each(func(_ int, sel *goquery.Selection) {
		if name := strings.TrimSpace(sel.Text()); name != "" {
			info.Tags = append(info.Tags, name)
		}
	})
	if series := strings.TrimSpace(doc.Find(".movie-info a[href^='/series/']").First().Text()); series != "" {
		info.Series = series
	}
	return info
}

var releasePattern = regexp.MustCompile(`配信日[^0-9]{0,12}(\d{4}/\d{1,2}/\d{1,2})`)

// parseRelease reads the 配信日 line. The current layout no longer uses the
// spec table, so the label is matched in the flattened page text as well.
// codeDate derives the release date from the code itself (MMDDYY-NNN): the site
// only shows 配信日 to members, but the code always carries the date.
func codeDate(code string) int64 {
	match := dateCodePattern.FindStringSubmatch(strings.TrimSpace(code))
	if match == nil || len(match[1]) != 6 {
		return 0
	}
	month := int(match[1][0]-'0')*10 + int(match[1][1]-'0')
	day := int(match[1][2]-'0')*10 + int(match[1][3]-'0')
	year := 2000 + int(match[1][4]-'0')*10 + int(match[1][5]-'0')
	if month < 1 || month > 12 || day < 1 || day > 31 {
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

func parseRelease(doc *goquery.Document) int64 {
	var found int64
	doc.Find(".movie-spec").EachWithBreak(func(_ int, sel *goquery.Selection) bool {
		if !strings.Contains(strings.TrimSpace(sel.Find(".spec-title").Text()), "配信日") {
			return true
		}
		found = parseDate(strings.TrimSpace(sel.Find(".spec-content").Text()))
		return false
	})
	if found != 0 {
		return found
	}
	text := doc.Text()
	if match := releasePattern.FindStringSubmatch(text); match != nil {
		return parseDate(match[1])
	}
	return 0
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
	return time.Date(year, time.Month(month), day, 0, 0, 0, 0, time.UTC).Unix()
}

// parseDuration turns 1:05:00 (h:m:s) or 59:11 (m:s) into minutes.
func parseDuration(value string) int {
	parts := strings.Split(strings.TrimSpace(value), ":")
	switch len(parts) {
	case 0:
		return 0
	case 1:
		minutes, err := strconv.Atoi(strings.TrimSpace(parts[0]))
		if err != nil {
			return 0
		}
		return minutes
	case 2:
		minutes, err := strconv.Atoi(strings.TrimSpace(parts[0]))
		if err != nil {
			return 0
		}
		return minutes
	default:
		hours, err := strconv.Atoi(strings.TrimSpace(parts[0]))
		if err != nil {
			return 0
		}
		minutes, err := strconv.Atoi(strings.TrimSpace(parts[1]))
		if err != nil {
			return 0
		}
		return hours*60 + minutes
	}
}
