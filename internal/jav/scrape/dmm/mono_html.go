package dmm

import (
	"context"
	"fmt"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"javboss/internal/jav/scrape/metadata"
	"javboss/internal/util"

	"github.com/PuerkitoBio/goquery"
)

// monoHTMLFallback reads a DVD-shop detail page when the streaming GraphQL API
// has no entry for the code. DVD-only and re-released titles (cid ending in
// "re") exist on the mono shop but not in the ppvContent API.
func (c *Client) monoHTMLFallback(ctx context.Context, code string) (*metadata.JavInfo, error) {
	detailURL, err := LookupMonoURL(ctx, code)
	if err != nil || detailURL == "" {
		return nil, metadata.ErrNotFound
	}
	fetchCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(fetchCtx, http.MethodGet, detailURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", monoUserAgent)
	req.Header.Set("Accept-Language", "ja-JP,ja;q=0.9")
	req.Header.Set("Cookie", "age_check_done=1; ckcy=1")
	resp, err := util.NewHTTPClient(20 * time.Second).Do(req)
	if err != nil {
		return nil, err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return nil, metadata.ErrNotFound
	}
	doc, err := goquery.NewDocumentFromReader(resp.Body)
	if err != nil {
		return nil, err
	}
	info := &metadata.JavInfo{Code: code, Provider: metadata.ProviderDMM}
	info.Title = strings.TrimSpace(doc.Find("h1#title").First().Text())
	if info.Title == "" {
		info.Title = strings.TrimSpace(doc.Find(`meta[property="og:title"]`).AttrOr("content", ""))
	}
	// The synopsis lives in the intro block as plain paragraphs; the meta
	// description is SEO boilerplate and must only be a last resort.
	introParts := make([]string, 0, 4)
	doc.Find("div.lh4 p, div#intro p, div#intro").Each(func(_ int, node *goquery.Selection) {
		text := strings.TrimSpace(node.Text())
		if text == "" || strings.Contains(text, "FANZA(ファンザ)") {
			return
		}
		introParts = append(introParts, text)
	})
	info.Description = strings.TrimSpace(strings.Join(introParts, "\n"))
	if info.Description == "" {
		info.Description = strings.TrimSpace(doc.Find(`meta[property="og:description"]`).AttrOr("content", ""))
	}
	if info.Description == "" {
		info.Description = strings.TrimSpace(doc.Find(`meta[name="description"]`).AttrOr("content", ""))
	}
	info.CoverURL = strings.TrimSpace(doc.Find(`meta[property="og:image"]`).AttrOr("content", ""))

	// The spec table pairs a label cell with its value cell.
	doc.Find("table tr").Each(func(_ int, row *goquery.Selection) {
		// DMM mixes <th> label rows and "label：</td><td>value" rows.
		cells := row.Find("th, td")
		if cells.Length() < 2 {
			return
		}
		label := strings.TrimSpace(strings.TrimSuffix(strings.TrimSpace(cells.First().Text()), "："))
		value := cells.Eq(1)
		switch {
		case strings.Contains(label, "出演者"):
			value.Find("a").Each(func(_ int, a *goquery.Selection) {
				if name := strings.TrimSpace(a.Text()); name != "" {
					info.Actors = append(info.Actors, name)
				}
			})
		case strings.Contains(label, "メーカー"):
			info.Studio = strings.TrimSpace(value.Find("a").First().Text())
			if info.Studio == "" {
				info.Studio = strings.TrimSpace(value.Text())
			}
		case strings.Contains(label, "レーベル"):
			// The label is not a studio: DMM exposes it as a genre-like tag.
			labelName := strings.TrimSpace(value.Find("a").First().Text())
			if labelName == "" {
				labelName = strings.TrimSpace(value.Text())
			}
			if labelName != "" {
				info.Tags = append(info.Tags, labelName)
			}
		case strings.Contains(label, "シリーズ"):
			info.Series = strings.TrimSpace(value.Find("a").First().Text())
			if info.Series == "" {
				info.Series = strings.TrimSpace(value.Text())
			}
		case strings.Contains(label, "ジャンル"):
			value.Find("a").Each(func(_ int, a *goquery.Selection) {
				if tag := strings.TrimSpace(a.Text()); tag != "" {
					info.Tags = append(info.Tags, tag)
				}
			})
		case strings.Contains(label, "収録時間"):
			info.DurationMin = parseMinutes(value.Text())
		case strings.Contains(label, "発売日"):
			info.ReleaseUnix = parseJapaneseDate(value.Find("a").First().Text(), value.Text())
		}
	})

	doc.Find("#sample-image-block li a, .sample-image-block li a").Each(func(_ int, link *goquery.Selection) {
		// The first slide is the package (cover) image, not a sample.
		if strings.Contains(link.AttrOr("name", ""), "package") {
			return
		}
		img := link.Find("img").First()
		if img.Length() == 0 {
			return
		}
		thumb := strings.TrimSpace(img.AttrOr("data-lazy", ""))
		if thumb == "" {
			thumb = strings.TrimSpace(img.AttrOr("data-src", ""))
		}
		if thumb == "" {
			thumb = strings.TrimSpace(img.AttrOr("src", ""))
		}
		// Placeholder gifs must never be stored as sample images.
		if thumb == "" || strings.Contains(thumb, "dummy_") || strings.HasSuffix(strings.ToLower(thumb), ".gif") {
			return
		}
		detail := strings.TrimSpace(link.AttrOr("href", ""))
		if !strings.HasPrefix(detail, "http") {
			detail = largeSampleURL(thumb)
		}
		info.SampleImages = append(info.SampleImages, metadata.SampleImage{
			ThumbnailURL: thumb,
			DetailURL:    detail,
		})
	})

	if info.Title == "" && len(info.SampleImages) == 0 && info.Description == "" {
		return nil, metadata.ErrNotFound
	}
	return info, nil
}

var monoMinutesPattern = regexp.MustCompile(`(\d+)\s*分`)

func parseMinutes(text string) int {
	match := monoMinutesPattern.FindStringSubmatch(text)
	if len(match) < 2 {
		return 0
	}
	minutes, _ := strconv.Atoi(match[1])
	return minutes
}

var monoDatePattern = regexp.MustCompile(`(\d{4})/(\d{1,2})/(\d{1,2})`)

func parseJapaneseDate(values ...string) int64 {
	for _, value := range values {
		match := monoDatePattern.FindStringSubmatch(strings.TrimSpace(value))
		if len(match) < 4 {
			continue
		}
		year, _ := strconv.Atoi(match[1])
		month, _ := strconv.Atoi(match[2])
		day, _ := strconv.Atoi(match[3])
		if year < 1990 || month < 1 || month > 12 || day < 1 || day > 31 {
			continue
		}
		return time.Date(year, time.Month(month), day, 0, 0, 0, 0, time.Local).Unix()
	}
	return 0
}

var dmmSampleLargePattern = regexp.MustCompile(`^(.*/)(.+)-(\d+)\.jpg$`)

// largeSampleURL turns DMM's "-1.jpg" sample thumbnail into the full-size
// "jp-1.jpg" picture served next to it.
func largeSampleURL(thumb string) string {
	if strings.Contains(thumb, "pics.dmm.co.jp") {
		if match := dmmSampleLargePattern.FindStringSubmatch(thumb); len(match) == 4 {
			return match[1] + match[2] + "jp-" + match[3] + ".jpg"
		}
		if strings.Contains(thumb, "ps.jpg") {
			return strings.Replace(thumb, "ps.jpg", "jp.jpg", 1)
		}
	}
	return thumb
}

var _ = fmt.Sprintf
