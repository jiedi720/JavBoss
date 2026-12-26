// Package mgstage reads movie metadata from MGS動画 (mgstage.com). Product
// pages expose a definition table (出演 / メーカー / シリーズ / 配信開始日 /
// 収録時間 / ジャンル / 品番), so the detail URL is derived from the code and a
// single GET returns everything the pipeline needs.
package mgstage

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/PuerkitoBio/goquery"

	"javboss/internal/jav/scrape/internal/ratelimit"
	"javboss/internal/jav/scrape/metadata"
)

const (
	mgstageBaseURL  = "https://www.mgstage.com"
	mgstageInterval = 1500 * time.Millisecond
	mgstageTimeout  = 30 * time.Second
	mgstageUA       = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

// Client retrieves metadata from MGS動画.
type Client struct {
	httpClient *http.Client
	limiter    *ratelimit.Limiter
	baseURL    string
}

// New creates a provider using the supplied non-nil HTTP client.
func New(httpClient *http.Client) *Client {
	return &Client{httpClient: httpClient, limiter: ratelimit.New(mgstageInterval), baseURL: mgstageBaseURL}
}

// OriginURL exposes the site the availability panel probes for this provider.
func (c *Client) OriginURL() string { return c.baseURL }

// LookupJavByCode fetches metadata for a given code.
func (c *Client) LookupJavByCode(ctx context.Context, code string) (*metadata.JavInfo, error) {
	code = strings.TrimSpace(code)
	if code == "" {
		return nil, metadata.ErrNotFound
	}
	ctx, cancel := context.WithTimeout(ctx, mgstageTimeout)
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
	url := c.baseURL + "/product/product_detail/" + normalizeCode(code) + "/"
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", mgstageUA)
	// adc=1 acknowledges the age gate so the product page renders.
	req.Header.Set("Cookie", "adc=1")
	req.Header.Set("Accept-Language", "ja")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("mgstage: request %s: %w", code, err)
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("mgstage: %s status %d", code, resp.StatusCode)
	}
	return io.ReadAll(io.LimitReader(resp.Body, 8<<20))
}

var (
	metaImagePattern = regexp.MustCompile(`(?i)<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']`)
	metaTitlePattern = regexp.MustCompile(`(?i)<meta[^>]+property=["']og:title["'][^>]*content=["']([^"']+)["']`)
	durationPattern  = regexp.MustCompile(`(\d+)`)
	spacePattern     = regexp.MustCompile(`\s+`)
	// cap_t1_0_x.jpg is the 49x73 thumbnail; cap_e_0_x.jpg is the real frame.
	mgstageSampleLargePattern = regexp.MustCompile(`cap_t\d+_`)
)

func parseDetail(body []byte, code string) *metadata.JavInfo {
	doc, err := goquery.NewDocumentFromReader(strings.NewReader(string(body)))
	if err != nil {
		return nil
	}

	fields := map[string][]string{}
	doc.Find("table tr").Each(func(_ int, row *goquery.Selection) {
		label := strings.TrimSpace(strings.TrimSuffix(row.Find("th").First().Text(), "："))
		if label == "" {
			return
		}
		cell := row.Find("td").First()
		if cell.Length() == 0 {
			return
		}
		var values []string
		cell.Find("a").Each(func(_ int, anchor *goquery.Selection) {
			if name := cleanText(anchor.Text()); name != "" {
				values = append(values, name)
			}
		})
		if len(values) == 0 {
			if name := cleanText(cell.Text()); name != "" {
				values = []string{name}
			}
		}
		if len(values) > 0 && fields[label] == nil {
			fields[label] = values
		}
	})

	found := firstOf(fields["品番"])
	if found == "" {
		return nil
	}
	if !sameCode(found, code) {
		return nil
	}

	title := cleanText(doc.Find("h1").Last().Text())
	if title == "" || strings.Contains(title, "MGS動画") {
		if match := metaTitlePattern.FindSubmatch(body); match != nil {
			title = cleanJapaneseTitle(cleanText(string(match[1])))
		}
	}
	if title == "" {
		return nil
	}

	info := &metadata.JavInfo{
		Title:    title,
		Code:     strings.ToUpper(strings.TrimSpace(code)),
		Provider: metadata.ProviderMgstage,
	}
	info.Actors = fields["出演"]
	info.Studio = firstOf(fields["メーカー"])
	info.Series = firstOf(fields["シリーズ"])
	info.Tags = fields["ジャンル"]

	if release := firstOf(fields["配信開始日"]); release == "" {
		release = firstOf(fields["商品発売日"])
		if unix := parseSlashDate(release); unix > 0 {
			info.ReleaseUnix = unix
		}
	} else if unix := parseSlashDate(release); unix > 0 {
		info.ReleaseUnix = unix
	}
	if runtime := firstOf(fields["収録時間"]); runtime != "" {
		if match := durationPattern.FindStringSubmatch(runtime); match != nil {
			info.DurationMin = atoi(match[1])
		}
	}
	// The introduction block uses nested <p> inside <p class="txt introduction">,
	// which HTML5 auto-closes, so .introduction itself parses as empty; read the
	// whole #introduction dd instead and drop the "…すべてを見る" expander.
	if intro := doc.Find("#introduction dd").First(); intro.Length() > 0 {
		intro.Find("p.more, #introduction_all").Remove()
		intro.Find("br").ReplaceWithHtml("\n")
		if desc := cleanDescription(intro.Text()); desc != "" {
			info.Description = desc
		}
	}
	if info.Description == "" {
		if desc := cleanText(doc.Find(".introduction").First().Text()); desc != "" {
			info.Description = desc
		}
	}
	if info.Description == "" {
		if match := metaDescPattern.FindSubmatch(body); match != nil {
			info.Description = cleanText(string(match[1]))
		}
	}
	seenSample := map[string]struct{}{}
	doc.Find("#sample_image img, .sample_image img, [data-fancybox] img").Each(func(_ int, img *goquery.Selection) {
		src, ok := img.Attr("data-src")
		if !ok || strings.TrimSpace(src) == "" {
			src, _ = img.Attr("src")
		}
		src = strings.TrimSpace(src)
		if src == "" || strings.Contains(src, "now_printing") {
			return
		}
		if idx := strings.LastIndex(src, "/"); idx >= 0 {
			key := src[idx+1:]
			if _, dup := seenSample[key]; dup {
				return
			}
			seenSample[key] = struct{}{}
		}
		detail := src
		// MGS serves 49x73 thumbnails as cap_t1_N and the real frame as cap_e_N
		// (561x840); derive the large one so the gallery is not stuck on thumbs.
		if large := mgstageSampleLargePattern.ReplaceAllString(src, "cap_e_"); large != src {
			detail = large
		} else if strings.Contains(src, "_s.") {
			detail = strings.Replace(src, "_s.", "_l.", 1)
		}
		info.SampleImages = append(info.SampleImages, metadata.SampleImage{
			ThumbnailURL: src,
			DetailURL:    detail,
		})
	})
	if match := metaImagePattern.FindSubmatch(body); match != nil {
		info.CoverURL = strings.TrimSpace(string(match[1]))
	}
	return info
}

// cleanJapaneseTitle strips the 「」 quotes MGS wraps around og:title and the
// trailing site name after the closing bracket.
func cleanJapaneseTitle(value string) string {
	value = strings.TrimPrefix(value, "「")
	if idx := strings.Index(value, "」"); idx > 0 {
		return strings.TrimSpace(value[:idx])
	}
	return value
}

func normalizeCode(code string) string {
	normalized := strings.ToUpper(strings.TrimSpace(code))
	normalized = strings.NewReplacer("_", "-", " ", "-").Replace(normalized)
	return normalized
}

func sameCode(left, right string) bool {
	normalize := func(value string) string {
		value = strings.ToUpper(strings.TrimSpace(value))
		return strings.NewReplacer("-", "", "_", "", " ", "").Replace(value)
	}
	return normalize(left) == normalize(right)
}

func parseSlashDate(value string) int64 {
	value = strings.TrimSpace(value)
	if len(value) < 10 {
		return 0
	}
	parsed, err := time.Parse("2006/01/02", value[:10])
	if err != nil {
		return 0
	}
	return parsed.Unix()
}

func firstOf(values []string) string {
	if len(values) == 0 {
		return ""
	}
	return values[0]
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
	return strings.TrimSpace(spacePattern.ReplaceAllString(value, " "))
}

var (
	horizontalSpacePattern = regexp.MustCompile(`[ 	\r\f\v]+`)
	multiNewlinePattern    = regexp.MustCompile(`\n{3,}`)
)

// cleanDescription preserves paragraph breaks from <br> tags while collapsing
// insignificant horizontal whitespace.
func cleanDescription(value string) string {
	out := horizontalSpacePattern.ReplaceAllString(value, " ")
	out = multiNewlinePattern.ReplaceAllString(out, "\n\n")
	return strings.TrimSpace(out)
}

// metaDescPattern reads the page summary when the introduction block is empty.
var metaDescPattern = regexp.MustCompile(`(?i)<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']`)
