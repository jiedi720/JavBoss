// Package avchecker reads work metadata and explicitly gender-labelled male
// cast from av-checker.com (AV共演チェッカー).
package avchecker

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/PuerkitoBio/goquery"

	"javboss/internal/jav/scrape/metadata"
)

const (
	DefaultBaseURL  = "https://av-checker.com"
	maxResponseSize = 4 << 20
)

var (
	releaseRe  = regexp.MustCompile(`配信開始\s*(\d{4})年(\d{1,2})月(\d{1,2})日`)
	durationRe = regexp.MustCompile(`収録時間\s*(\d+)\s*分`)
	leadingNum = regexp.MustCompile(`^\d+`)
	workCount  = regexp.MustCompile(`[\d,]+作品$`)
	descMaleRe = regexp.MustCompile(`出演男優[:：]\s*([^。]+)`)
)

// Client fetches one work page per code.
type Client struct {
	httpClient *http.Client
}

func New(httpClient *http.Client) *Client {
	if httpClient == nil {
		httpClient = &http.Client{Timeout: 20 * time.Second}
	}
	return &Client{httpClient: httpClient}
}

func (c *Client) OriginURL() string { return DefaultBaseURL }

// LookupJavByCode returns title, release, duration, maker, tags, actresses and
// the explicitly marked MaleActors list for the given code.
func (c *Client) LookupJavByCode(ctx context.Context, code string) (*metadata.JavInfo, error) {
	code = strings.TrimSpace(code)
	if code == "" {
		return nil, metadata.ErrNotFound
	}
	pageURL := fmt.Sprintf("%s/work/%s/", DefaultBaseURL, strings.ToLower(code))
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, pageURL, nil)
	if err != nil {
		return nil, fmt.Errorf("avchecker: build request: %w", err)
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
	req.Header.Set("Accept", "text/html,application/xhtml+xml")
	req.Header.Set("Accept-Language", "ja-JP,ja;q=0.9")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("avchecker: request: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusNotFound {
		return nil, metadata.ErrNotFound
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("avchecker: unexpected status %d", resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxResponseSize))
	if err != nil {
		return nil, fmt.Errorf("avchecker: read body: %w", err)
	}
	return ParseWorkPage(string(body), code)
}

// ParseWorkPage extracts metadata from an av-checker work page.
func ParseWorkPage(html, code string) (*metadata.JavInfo, error) {
	doc, err := goquery.NewDocumentFromReader(strings.NewReader(html))
	if err != nil {
		return nil, fmt.Errorf("avchecker: parse page: %w", err)
	}
	head := doc.Find(".avc-workhead")
	if head.Length() == 0 {
		return nil, metadata.ErrNotFound
	}
	info := &metadata.JavInfo{
		Code:     code,
		Provider: metadata.ProviderAVChecker,
	}
	if hinban := strings.TrimSpace(head.Find(".avc-workhead__hinban").First().Text()); hinban != "" {
		info.Code = hinban
	}
	info.Title = strings.Join(strings.Fields(head.Find(".avc-workhead__title").First().Text()), " ")
	if img := head.Find("img").First(); img.Length() > 0 {
		if src, ok := img.Attr("src"); ok && strings.HasPrefix(src, "http") {
			info.CoverURL = src
		}
	}

	text := strings.Join(strings.Fields(doc.Text()), " ")
	if m := releaseRe.FindStringSubmatch(text); m != nil {
		year, _ := strconv.Atoi(m[1])
		month, _ := strconv.Atoi(m[2])
		day, _ := strconv.Atoi(m[3])
		jst := time.FixedZone("JST", 9*3600)
		info.ReleaseUnix = time.Date(year, time.Month(month), day, 0, 0, 0, 0, jst).Unix()
	}
	if m := durationRe.FindStringSubmatch(text); m != nil {
		info.DurationMin, _ = strconv.Atoi(m[1])
	}

	spec := func(label string) string {
		var value string
		doc.Find(".avc-spec li").EachWithBreak(func(_ int, li *goquery.Selection) bool {
			if strings.TrimSpace(li.Find("span").First().Text()) == label {
				value = strings.TrimSpace(li.Find("a").First().Text())
				if value == "" {
					value = strings.TrimSpace(li.Text())
				}
				return false
			}
			return true
		})
		return value
	}
	info.Studio = spec("メーカー")
	info.Series = spec("シリーズ")

	seenMale := make(map[string]bool)
	seenActress := make(map[string]bool)
	doc.Find(`a[href*="/actor/"]`).Each(func(_ int, s *goquery.Selection) {
		name := cleanCastName(s.Text())
		if name != "" && !seenMale[name] {
			seenMale[name] = true
			info.MaleActors = append(info.MaleActors, name)
		}
	})
	doc.Find(`a[href*="/actress/"]`).Each(func(_ int, s *goquery.Selection) {
		name := cleanCastName(s.Text())
		if name != "" && !seenActress[name] {
			seenActress[name] = true
			info.Actors = append(info.Actors, name)
		}
	})
	if len(info.MaleActors) == 0 {
		if desc, ok := doc.Find(`meta[name="description"]`).Attr("content"); ok {
			if m := descMaleRe.FindStringSubmatch(desc); m != nil {
				for _, raw := range strings.Split(m[1], "・") {
					if name := strings.TrimSpace(raw); name != "" {
						info.MaleActors = append(info.MaleActors, name)
					}
				}
			}
		}
	}

	seenTag := make(map[string]bool)
	doc.Find(`a[href*="/genre/"]`).Each(func(_ int, s *goquery.Selection) {
		tag := strings.TrimSpace(s.Text())
		if tag != "" && !seenTag[tag] {
			seenTag[tag] = true
			info.Tags = append(info.Tags, tag)
		}
	})

	if info.Title == "" && len(info.Actors) == 0 && len(info.MaleActors) == 0 {
		return nil, metadata.ErrNotFound
	}
	return info, nil
}

// cleanCastName strips the leading age/profile number and trailing work count
// from actor links such as "60ウルフ田中2,840作品".
func cleanCastName(raw string) string {
	name := strings.Join(strings.Fields(raw), " ")
	name = leadingNum.ReplaceAllString(name, "")
	name = workCount.ReplaceAllString(name, "")
	return strings.TrimSpace(name)
}
