package avbase

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"javboss/internal/jav/scrape/metadata"
)

// nextDataPattern pulls the Next.js page payload, which carries the whole work
// record as JSON instead of having to scrape the rendered page.
var nextDataPattern = regexp.MustCompile(`(?s)<script id="__NEXT_DATA__" type="application/json">(.*?)</script>`)

// avbaseDateLayout is how the site prints release dates inside its JSON payload.
const avbaseDateLayout = "Mon Jan 02 2006 15:04:05 GMT-0700"

type nextData struct {
	Props struct {
		PageProps struct {
			Work avbaseWork `json:"work"`
		} `json:"pageProps"`
	} `json:"props"`
}

type avbaseWork struct {
	WorkID   string          `json:"work_id"`
	Title    string          `json:"title"`
	MinDate  string          `json:"min_date"`
	Casts    []avbaseCast    `json:"casts"`
	Genres   []namedRef      `json:"genres"`
	Tags     []namedRef      `json:"tags"`
	Products []avbaseProduct `json:"products"`
}

type avbaseCast struct {
	Actor namedRef `json:"actor"`
	Note  string   `json:"note"`
}

type namedRef struct {
	Name string `json:"name"`
}

type avbaseProduct struct {
	ProductID       string    `json:"product_id"`
	Date            string    `json:"date"`
	Maker           *namedRef `json:"maker"`
	Label           *namedRef `json:"label"`
	Series          *namedRef `json:"series"`
	ImageURL        string    `json:"image_url"`
	SampleImageURLs []string  `json:"sample_image_urls"`
	ItemInfo        struct {
		Volume int `json:"volume"`
	} `json:"iteminfo"`
}

// LookupJavByCode reads one work page (https://www.avbase.net/works/<code>) and
// maps it onto the metadata the library stores. The site only wants a browser
// user agent; no JavaScript is required.
func (c *Client) LookupJavByCode(ctx context.Context, code string) (*metadata.JavInfo, error) {
	code = strings.ToUpper(strings.TrimSpace(code))
	if code == "" {
		return nil, metadata.ErrNotFound
	}
	target := "https://www.avbase.net/works/" + url.PathEscape(code)
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return nil, err
	}
	request.Header.Set("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
	request.Header.Set("Accept", "text/html,application/xhtml+xml")
	request.Header.Set("Accept-Language", "ja,en;q=0.9")

	client := c.plainHTTPClient()
	response, err := client.Do(request)
	if err != nil {
		return nil, err
	}
	defer response.Body.Close()
	if response.StatusCode == http.StatusNotFound {
		return nil, metadata.ErrNotFound
	}
	if response.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("avbase: status %d", response.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(response.Body, 4<<20))
	if err != nil {
		return nil, err
	}
	match := nextDataPattern.FindSubmatch(body)
	if match == nil {
		return nil, metadata.ErrNotFound
	}
	var data nextData
	if err := json.Unmarshal(match[1], &data); err != nil {
		return nil, err
	}
	work := data.Props.PageProps.Work
	if strings.TrimSpace(work.WorkID) == "" && strings.TrimSpace(work.Title) == "" {
		return nil, metadata.ErrNotFound
	}

	info := &metadata.JavInfo{
		Code:     code,
		Title:    strings.TrimSpace(work.Title),
		Provider: metadata.ProviderAVBase,
	}
	for _, cast := range work.Casts {
		if name := strings.TrimSpace(cast.Actor.Name); name != "" {
			info.Actors = append(info.Actors, name)
		}
	}
	for _, genre := range work.Genres {
		if name := strings.TrimSpace(genre.Name); name != "" {
			info.Tags = append(info.Tags, name)
		}
	}
	if unix := parseAVBaseDate(work.MinDate); unix > 0 {
		info.ReleaseUnix = unix
	}
	if len(work.Products) > 0 {
		product := work.Products[0]
		if info.ReleaseUnix == 0 {
			info.ReleaseUnix = parseAVBaseDate(product.Date)
		}
		if product.Maker != nil {
			info.Studio = strings.TrimSpace(product.Maker.Name)
		}
		if product.Series != nil {
			info.Series = strings.TrimSpace(product.Series.Name)
		} else if product.Label != nil {
			info.Series = strings.TrimSpace(product.Label.Name)
		}
		if product.ItemInfo.Volume > 0 {
			info.DurationMin = product.ItemInfo.Volume
		}
		if image := strings.TrimSpace(product.ImageURL); image != "" {
			info.CoverURL = image
		}
		for _, sample := range product.SampleImageURLs {
			sample = strings.TrimSpace(sample)
			if sample == "" {
				continue
			}
			info.SampleImages = append(info.SampleImages, metadata.SampleImage{
				ThumbnailURL: sample,
				DetailURL:    sample,
			})
		}
	}
	return info, nil
}

// plainHTTPClient returns the pool used for plain HTTP reads.
func (c *Client) plainHTTPClient() *http.Client {
	if c != nil && c.httpClient != nil {
		return c.httpClient
	}
	return &http.Client{Timeout: 30 * time.Second}
}

func parseAVBaseDate(value string) int64 {
	value = strings.TrimSpace(value)
	if value == "" {
		return 0
	}
	if parsed, err := time.Parse(avbaseDateLayout, value); err == nil {
		return parsed.Unix()
	}
	if parsed, err := time.Parse("2006-01-02", value); err == nil {
		return parsed.Unix()
	}
	return 0
}
