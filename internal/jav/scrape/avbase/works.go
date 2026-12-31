package avbase

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"javboss/internal/jav/scrape/internal/parseutil"
	"javboss/internal/jav/scrape/metadata"
	"javboss/internal/util"
)

// nextDataPattern pulls the Next.js page payload, which carries the whole work
// record as JSON instead of having to scrape the rendered page.
var nextDataPattern = regexp.MustCompile(`(?s)<script id="__NEXT_DATA__" type="application/json">(.*?)</script>`)

// avbaseDateLayout is how the site prints release dates inside its JSON payload.
const avbaseDateLayout = "Mon Jan 02 2006 15:04:05 GMT-0700"

const avbaseOrigin = "https://www.avbase.net"

// separators and the two number patterns normalise codes so a search hit can be
// compared with the code the caller asked for (ABC-001 == abc001 == ABC0001).
var (
	separators      = strings.NewReplacer("-", "", "_", "", " ", "")
	compactNumber   = regexp.MustCompile("^([A-Z0-9]*[A-Z])([0-9]+)$")
	trailingNumber  = regexp.MustCompile("^([A-Z0-9]*[A-Z])0*([0-9]+)$")
	avbaseSearchURL = avbaseOrigin + "/works?q="
)

func codeKey(code string) string {
	return trailingNumber.ReplaceAllString(separators.Replace(util.NormalizeJavCode(code)), "$1-$2")
}

type nextData struct {
	Props struct {
		PageProps struct {
			Work  avbaseWork   `json:"work"`
			Works []searchWork `json:"works"`
		} `json:"pageProps"`
	} `json:"props"`
}

type searchWork struct {
	WorkID   string          `json:"work_id"`
	Prefix   string          `json:"prefix"`
	Products []searchProduct `json:"products"`
}

type searchProduct struct {
	ProductID string `json:"product_id"`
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
// user agent; no JavaScript is required. A code that has no canonical page is
// resolved through the site's own search, which knows the prefixed work ids.
func (c *Client) LookupJavByCode(ctx context.Context, code string) (*metadata.JavInfo, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	code = util.NormalizeJavCode(strings.ToUpper(strings.TrimSpace(code)))
	if code == "" || codeKey(code) == "" {
		return nil, metadata.ErrNotFound
	}
	info, err := c.lookupWork(ctx, code, code)
	if info != nil || (err != nil && !errors.Is(err, metadata.ErrNotFound)) {
		return info, err
	}
	workPath, err := c.searchWorkPath(ctx, code)
	if err != nil || workPath == "" {
		if err != nil && !errors.Is(err, metadata.ErrNotFound) {
			return nil, err
		}
		return nil, metadata.ErrNotFound
	}
	return c.lookupWork(ctx, code, workPath)
}

// lookupWork fetches one work page. workPath is what the site expects after
// /works/, which may carry an "prefix:id" form for prefixed catalogues.
func (c *Client) lookupWork(ctx context.Context, code, workPath string) (*metadata.JavInfo, error) {
	body, err := c.fetch(ctx, avbaseOrigin+"/works/"+workPath)
	if err != nil {
		return nil, err
	}
	var data nextData
	if err := json.Unmarshal(body, &data); err != nil {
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
		name := strings.TrimSpace(cast.Actor.Name)
		if name == "" {
			continue
		}
		// AVBASE marks male cast explicitly; they belong to the male actor list.
		if note := strings.TrimSpace(cast.Note); note == "男優" || note == "男优" {
			info.MaleActors = append(info.MaleActors, name)
			continue
		}
		info.Actors = append(info.Actors, name)
	}
	info.Actors = parseutil.DedupeNonEmpty(info.Actors)
	info.MaleActors = parseutil.DedupeNonEmpty(info.MaleActors)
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

// searchWorkPath asks the site's search for the code and returns the work page
// path of the best hit, including any prefix a prefixed catalogue needs.
// Different catalogs reuse work ids, so a matching product id or the canonical
// unprefixed entry wins over search result order. Two equally good hits mean an
// ambiguous code and no result.
func (c *Client) searchWorkPath(ctx context.Context, code string) (string, error) {
	compact := separators.Replace(code)
	dashed := compactNumber.ReplaceAllString(compact, "$1-$2")
	target := codeKey(code)
	for _, term := range parseutil.DedupeNonEmpty([]string{code, compact, dashed}) {
		body, err := c.fetch(ctx, avbaseSearchURL+url.QueryEscape(term))
		if errors.Is(err, metadata.ErrNotFound) {
			continue
		}
		if err != nil {
			return "", err
		}
		var data nextData
		if err := json.Unmarshal(body, &data); err != nil {
			return "", err
		}
		best, ok := selectSearchWork(data.Props.PageProps.Works, target)
		if !ok {
			continue
		}
		path := url.PathEscape(best.WorkID)
		if best.Prefix != "" {
			path = url.PathEscape(best.Prefix) + ":" + path
		}
		return path, nil
	}
	return "", metadata.ErrNotFound
}

// selectSearchWork picks the best work page for target. Different catalogs
// reuse work ids, so a matching product id or the canonical unprefixed entry
// wins over search result order; two equally good hits mean an ambiguous code
// and no result.
func selectSearchWork(works []searchWork, target string) (searchWork, bool) {
	var best searchWork
	bestRank := -1
	ambiguous := false
	for _, hit := range works {
		if codeKey(hit.WorkID) != target {
			continue
		}
		rank := 0
		if hit.Prefix == "" {
			rank++
		}
		for _, product := range hit.Products {
			if codeKey(product.ProductID) == target {
				rank += 2
				break
			}
		}
		switch {
		case rank > bestRank:
			best, bestRank, ambiguous = hit, rank, false
		case rank == bestRank && best.WorkID != hit.WorkID:
			ambiguous = true
		}
	}
	if ambiguous || best.WorkID == "" {
		return searchWork{}, false
	}
	return best, true
}

// fetch reads one avbase page's Next.js payload. A missing page is reported as
// ErrNotFound so callers can fall back to another spelling; anything else is a
// real failure.
func (c *Client) fetch(ctx context.Context, target string) ([]byte, error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return nil, err
	}
	request.Header.Set("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
	request.Header.Set("Accept", "text/html,application/xhtml+xml")
	request.Header.Set("Accept-Language", "ja,en;q=0.9")

	response, err := c.plainHTTPClient().Do(request)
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
	return match[1], nil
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
// LookupActressByCode resolves the only female cast member of a work code to
// that performer's profile. Solo work codes are what the profile job passes in.
func (c *Client) LookupActressByCode(ctx context.Context, code string) (*metadata.ActressInfo, error) {
	info, err := c.LookupJavByCode(ctx, code)
	if err != nil {
		return nil, err
	}
	if len(info.Actors) != 1 {
		return nil, metadata.ErrNotFound
	}
	return c.LookupActressByName(ctx, info.Actors[0])
}
