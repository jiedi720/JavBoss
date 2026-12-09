// Package dmm reads movie metadata from DMM's public video GraphQL endpoint.
// DMM is the canonical Japanese censored source: one JSON response carries the
// official title, actresses, maker, label, series, genres, duration, package
// image and sample images, so no HTML scraping is involved.
package dmm

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"time"

	"javboss/internal/jav/scrape/internal/ratelimit"
	"javboss/internal/jav/scrape/metadata"
)

// Client retrieves metadata from DMM.
type Client struct {
	httpClient *http.Client
	limiter    *ratelimit.Limiter
}

const (
	dmmBaseURL         = "https://video.dmm.co.jp/av/content/?id="
	dmmRequestInterval = 1200 * time.Millisecond
	dmmLookupTimeout   = 30 * time.Second
)

// LookupJavByCode fetches metadata for a given code.
func (c *Client) LookupJavByCode(ctx context.Context, code string) (*metadata.JavInfo, error) {
	code = strings.TrimSpace(code)
	if code == "" {
		return nil, metadata.ErrNotFound
	}

	ctx, cancel := context.WithTimeout(ctx, dmmLookupTimeout)
	defer cancel()

	var lastErr error
	for _, cid := range cidCandidates(code) {
		item, err := c.fetchContent(ctx, cid)
		if err != nil {
			lastErr = err
			continue
		}
		info := contentToInfo(item, code)
		if info == nil {
			continue
		}
		return info, nil
	}
	// DVD-only or re-released works (cid ...re) are missing from the streaming
	// API but still have a mono shop page, so read that before giving up.
	if info, err := c.monoHTMLFallback(ctx, code); err == nil && info != nil {
		return info, nil
	}
	if lastErr != nil && lastErr != metadata.ErrNotFound {
		return nil, lastErr
	}
	return nil, metadata.ErrNotFound
}

// LookupMovieURLByCode resolves a code to its DMM content page.
func (c *Client) LookupMovieURLByCode(ctx context.Context, code string) (string, error) {
	code = strings.TrimSpace(code)
	if code == "" {
		return "", metadata.ErrNotFound
	}

	ctx, cancel := context.WithTimeout(ctx, dmmLookupTimeout)
	defer cancel()

	for _, cid := range cidCandidates(code) {
		item, err := c.fetchContent(ctx, cid)
		if err != nil {
			continue
		}
		if id := strings.TrimSpace(item.ID); id != "" {
			return dmmBaseURL + id, nil
		}
	}
	return "", metadata.ErrNotFound
}

// New creates a provider using the supplied non-nil HTTP client.
func New(httpClient *http.Client) *Client {
	return &Client{httpClient: httpClient, limiter: ratelimit.New(dmmRequestInterval)}
}

// OriginURL exposes the site the availability panel probes for this provider.
func (c *Client) OriginURL() string { return "https://video.dmm.co.jp" }

// content mirrors the ppvContent fields the pipeline consumes.
type content struct {
	ID            string  `json:"id"`
	Title         string  `json:"title"`
	Description   string  `json:"description"`
	MakerReleased string  `json:"makerReleasedAt"`
	Duration      int     `json:"duration"`
	PackageImage  image   `json:"packageImage"`
	SampleImages  []image `json:"sampleImages"`
	Actresses     []named `json:"actresses"`
	Directors     []named `json:"directors"`
	Maker         *named  `json:"maker"`
	Label         *named  `json:"label"`
	Series        *named  `json:"series"`
	Genres        []named `json:"genres"`
}

type image struct {
	LargeURL  string `json:"largeUrl"`
	MediumURL string `json:"mediumUrl"`
	Large     string `json:"largeImageUrl"`
}

type named struct {
	Name string `json:"name"`
}

const contentQueryTemplate = `query {
  ppvContent(id: "%s") {
    id
    title
    description
    makerReleasedAt
    duration
    packageImage { largeUrl mediumUrl }
    sampleImages { largeImageUrl }
    actresses { name }
    directors { name }
    maker { name }
    label { name }
    series { name }
    genres { name }
  }
}`

func (c *Client) fetchContent(ctx context.Context, cid string) (*content, error) {
	if err := c.limiter.Wait(ctx); err != nil {
		return nil, err
	}

	payload, err := json.Marshal(map[string]string{
		"query": fmt.Sprintf(contentQueryTemplate, cid),
	})
	if err != nil {
		return nil, err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://api.video.dmm.co.jp/graphql", strings.NewReader(string(payload)))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	// 固定日语，否则 DMM 会按出口地区返回中文题材名，标签就会中英日混着来。
	req.Header.Set("Accept-Language", "ja-JP,ja;q=0.9")
	req.Header.Set("Origin", "https://video.dmm.co.jp")
	req.Header.Set("Referer", "https://video.dmm.co.jp/")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("dmm: request cid=%s: %w", cid, err)
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("dmm: cid=%s status %d", cid, resp.StatusCode)
	}

	var decoded struct {
		Data struct {
			Content *content `json:"ppvContent"`
		} `json:"data"`
		Errors []struct {
			Message string `json:"message"`
		} `json:"errors"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&decoded); err != nil {
		return nil, fmt.Errorf("dmm: decode cid=%s: %w", cid, err)
	}
	if len(decoded.Errors) > 0 {
		return nil, fmt.Errorf("dmm: cid=%s graphql: %s", cid, decoded.Errors[0].Message)
	}
	if decoded.Data.Content == nil || strings.TrimSpace(decoded.Data.Content.Title) == "" {
		return nil, metadata.ErrNotFound
	}
	return decoded.Data.Content, nil
}

func contentToInfo(item *content, code string) *metadata.JavInfo {
	if item == nil || strings.TrimSpace(item.Title) == "" {
		return nil
	}
	// DMM reports duration in seconds; the pipeline stores minutes.
	durationMin := item.Duration / 60
	if durationMin == 0 && item.Duration > 0 {
		durationMin = item.Duration
	}
	info := &metadata.JavInfo{
		Title:       cleanText(item.Title),
		Code:        strings.ToUpper(strings.TrimSpace(code)),
		DurationMin: durationMin,
		Description: cleanDescription(item.Description),
		Provider:    metadata.ProviderDMM,
	}
	if item.Maker != nil {
		info.Studio = cleanText(item.Maker.Name)
	}
	if info.Studio == "" && item.Label != nil {
		info.Studio = cleanText(item.Label.Name)
	}
	if item.Series != nil {
		info.Series = cleanText(item.Series.Name)
	}
	info.ReleaseUnix = parseDMMDate(item.MakerReleased)

	for _, actor := range item.Actresses {
		if name := cleanText(actor.Name); name != "" {
			info.Actors = append(info.Actors, name)
		}
	}
	for _, genre := range item.Genres {
		if name := cleanText(genre.Name); name != "" {
			info.Tags = append(info.Tags, name)
		}
	}
	info.CoverURL = firstNonEmpty(item.PackageImage.LargeURL, item.PackageImage.MediumURL)
	for _, sample := range item.SampleImages {
		full := firstNonEmpty(sample.Large, sample.LargeURL)
		if full == "" {
			continue
		}
		info.SampleImages = append(info.SampleImages, metadata.SampleImage{ThumbnailURL: full, DetailURL: full})
	}
	return info
}

func parseDMMDate(value string) int64 {
	value = strings.TrimSpace(value)
	if value == "" {
		return 0
	}
	if len(value) >= 10 {
		value = value[:10]
	}
	parsed, err := time.Parse("2006-01-02", value)
	if err != nil {
		return 0
	}
	return parsed.Unix()
}

// cidCandidates renders the content ids DMM may use for a code. DMM pads the
// numeric part to five digits (IPX-228 -> ipx00228); a few older works are
// stored unpadded, so both shapes are attempted.
func cidCandidates(code string) []string {
	normalized := strings.ToLower(strings.TrimSpace(code))
	normalized = strings.NewReplacer("-", "", "_", "", " ", "").Replace(normalized)

	out := make([]string, 0, 3)
	seen := map[string]struct{}{}
	add := func(value string) {
		if value == "" {
			return
		}
		if _, ok := seen[value]; ok {
			return
		}
		seen[value] = struct{}{}
		out = append(out, value)
	}

	// Split the leading letters from the trailing number/suffix.
	idx := 0
	for idx < len(normalized) && normalized[idx] >= 'a' && normalized[idx] <= 'z' {
		idx++
	}
	if idx > 0 && idx < len(normalized) {
		prefix, rest := normalized[:idx], normalized[idx:]
		digits := rest
		suffix := ""
		for i, r := range rest {
			if r < '0' || r > '9' {
				digits = rest[:i]
				suffix = rest[i:]
				break
			}
		}
		if digits != "" {
			add(prefix + leftPad(digits, 5) + suffix)
			add(prefix + digits + suffix)
			// Rental-only works carry a leading 6 (SNIS-166 lives at 6snis166).
			add("6" + prefix + digits + suffix)
			add("6" + prefix + leftPad(digits, 5) + suffix)
		}
	}
	add(normalized)
	return out
}

func leftPad(value string, width int) string {
	if len(value) >= width {
		return value
	}
	return strings.Repeat("0", width-len(value)) + value
}

func firstNonEmpty(values ...string) string {
	for _, value := range values {
		if strings.TrimSpace(value) != "" {
			return strings.TrimSpace(value)
		}
	}
	return ""
}

// cleanText normalises the full-width spaces DMM uses in titles.
func cleanText(value string) string {
	value = strings.ReplaceAll(value, "\u3000", " ")
	return strings.TrimSpace(value)
}

// dmmBreakTag matches the <br>, <br/> and <br /> line-break markers that DMM
// puts in synopses, case-insensitively.
var dmmBreakTag = regexp.MustCompile(`(?i)<br\s*/?>`)

// cleanDescription turns DMM's HTML <br> markers into real newlines before the
// usual cleanText normalisation. The detail view renders the synopsis with
// whitespace-pre-line, so this shows up as proper line breaks instead of a
// literal "<br>" string.
func cleanDescription(value string) string {
	return cleanText(dmmBreakTag.ReplaceAllString(value, "\n"))
}
