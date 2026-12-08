// Package pondo reads the D2Pass family sites (1pondo, 10musume). Both serve a
// small JSON document per movie, so one client covers them with different
// domains and studio labels.
package pondo

import (
	"context"
	"encoding/json"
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
	interval  = 1500 * time.Millisecond
	timeout   = 30 * time.Second
	userAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

// Client reads one D2Pass site.
type Client struct {
	httpClient *http.Client
	limiter    *ratelimit.Limiter
	domain     string
	studio     string
	provider   metadata.Provider
	baseURL    string
}

// New1Pondo builds the 1pondo provider.
func New1Pondo(httpClient *http.Client) *Client {
	return newClient(httpClient, "www.1pondo.tv", "一本道", metadata.Provider1Pondo)
}

// New10Musume builds the 10musume provider.
func New10Musume(httpClient *http.Client) *Client {
	return newClient(httpClient, "www.10musume.com", "天然むすめ", metadata.Provider10Musume)
}

func newClient(httpClient *http.Client, domain, studio string, provider metadata.Provider) *Client {
	base := "https://" + domain
	return &Client{
		httpClient: httpClient,
		limiter:    ratelimit.New(interval),
		domain:     domain,
		studio:     studio,
		provider:   provider,
		baseURL:    base,
	}
}

// OriginURL exposes the site used by the availability panel.
func (c *Client) OriginURL() string { return c.baseURL }

var movieIDPattern = regexp.MustCompile(`(\d{6})[-_](\d{2,3})`)

// LookupJavByCode resolves one movie by codes like 010116_001 or 1PON-010116_001.
func (c *Client) LookupJavByCode(ctx context.Context, code string) (*metadata.JavInfo, error) {
	movieID := normalizeMovieID(code)
	if movieID == "" {
		return nil, metadata.ErrNotFound
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	detail, err := c.fetch(ctx, movieID)
	if err != nil {
		return nil, err
	}
	if detail == nil || strings.TrimSpace(detail.Title) == "" || detail.Status != nil && !*detail.Status {
		return nil, metadata.ErrNotFound
	}
	uncensored := true
	info := &metadata.JavInfo{
		Code:         strings.ToUpper(strings.TrimSpace(code)),
		Title:        strings.TrimSpace(detail.Title),
		Studio:       c.studio,
		Series:       strings.TrimSpace(detail.Series),
		ReleaseUnix:  parseDate(detail.Release),
		DurationMin:  detail.Duration / 60,
		Tags:         cleanNames(detail.UCNAME),
		Actors:       cleanNames(preferredActors(detail)),
		CoverURL:     firstNonEmpty(detail.ThumbHigh, detail.MovieThumb),
		IsUncensored: &uncensored,
		Provider:     c.provider,
	}
	if info.DurationMin == 0 && detail.Duration > 0 && detail.Duration < 500 {
		// A few entries report minutes instead of seconds.
		info.DurationMin = detail.Duration
	}
	return info, nil
}

type movieDetail struct {
	MovieID     string   `json:"MovieID"`
	Title       string   `json:"Title"`
	Status      *bool    `json:"Status"`
	ActressesJa []string `json:"ActressesJa"`
	ActressesEn []string `json:"ActressesEn"`
	UCNAME      []string `json:"UCNAME"`
	Release     string   `json:"Release"`
	Duration    int      `json:"Duration"`
	Series      string   `json:"Series"`
	ThumbHigh   string   `json:"ThumbHigh"`
	MovieThumb  string   `json:"MovieThumb"`
}

// normalizeMovieID extracts the 6digit_num id used by the D2Pass JSON API.
func normalizeMovieID(code string) string {
	clean := strings.ToUpper(strings.TrimSpace(code))
	if match := movieIDPattern.FindStringSubmatch(clean); match != nil {
		return match[1] + "_" + match[2]
	}
	return ""
}

func (c *Client) fetch(ctx context.Context, movieID string) (*movieDetail, error) {
	if err := c.limiter.Wait(ctx); err != nil {
		return nil, err
	}
	url := c.baseURL + "/dyn/phpauto/movie_details/movie_id/" + movieID + ".json"
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", userAgent)
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Referer", c.baseURL+"/")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("pondo: request %s: %w", movieID, err)
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("pondo: %s status %d", movieID, resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return nil, err
	}
	var detail movieDetail
	if err := json.Unmarshal(body, &detail); err != nil {
		return nil, fmt.Errorf("pondo: decode %s: %w", movieID, err)
	}
	return &detail, nil
}

func preferredActors(detail *movieDetail) []string {
	if len(detail.ActressesJa) > 0 {
		return detail.ActressesJa
	}
	return detail.ActressesEn
}

func cleanNames(values []string) []string {
	out := make([]string, 0, len(values))
	seen := map[string]struct{}{}
	for _, value := range values {
		name := strings.TrimSpace(value)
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

var datePattern = regexp.MustCompile(`(\d{4})[/-](\d{1,2})[/-](\d{1,2})`)

func parseDate(value string) int64 {
	match := datePattern.FindStringSubmatch(value)
	if match == nil {
		return 0
	}
	year, month, day := atoi(match[1]), atoi(match[2]), atoi(match[3])
	if year == 0 || month == 0 || day == 0 {
		return 0
	}
	return time.Date(year, time.Month(month), day, 0, 0, 0, 0, time.UTC).Unix()
}

func atoi(value string) int {
	result := 0
	for _, r := range value {
		if r < '0' || r > '9' {
			return 0
		}
		result = result*10 + int(r-'0')
	}
	return result
}

func firstNonEmpty(values ...string) string {
	for _, value := range values {
		if strings.TrimSpace(value) != "" {
			return strings.TrimSpace(value)
		}
	}
	return ""
}
