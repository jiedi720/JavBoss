package avbase

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"javboss/internal/jav/scrape/internal/winfetch"
	"javboss/internal/jav/scrape/metadata"
	"javboss/internal/util"
	"javboss/internal/util/curlfetch"
)

const avbaseProfileBaseURL = "https://www.avbase.net"

var (
	avbaseFieldPattern   = regexp.MustCompile(`(?s)<span class="text-gray-500 text-xs min-w-16">([^<]*)</span><span class="text-right text-sm">(.*?)</span>`)
	avbaseHeadingPattern = regexp.MustCompile(`(?s)<h1[^>]*>(.*?)</h1>`)
	avbaseTagPattern     = regexp.MustCompile(`<[^>]+>`)
)

// buildAVBaseProfileURL builds the public talent page URL. The site resolves the
// name segment directly, so no search endpoint is required.
func buildAVBaseProfileURL(name string) string {
	return strings.TrimRight(avbaseProfileBaseURL, "/") + "/talents/" + url.PathEscape(strings.TrimSpace(name))
}

// lookupViaHTTP reads the profile page with plain HTTP first and falls back to
// the Windows curl bridge (Cloudflare fingerprints the TLS stack, and Schannel
// passes where the Go/Linux stacks are rejected).
func (c *Client) lookupViaHTTP(ctx context.Context, name string) (*metadata.ActressInfo, error) {
	target := buildAVBaseProfileURL(name)
	body, status, err := c.getHTML(ctx, target)
	if err != nil {
		return nil, err
	}
	switch {
	case status == http.StatusNotFound:
		return nil, metadata.ErrNotFound
	case status != http.StatusOK:
		return nil, fmt.Errorf("avbase: http %d", status)
	}
	profile, ok := parseAVBaseProfileHTML(body, target)
	if !ok {
		return nil, metadata.ErrNotFound
	}
	return toActressInfo(profile), nil
}

func (c *Client) getHTML(ctx context.Context, target string) ([]byte, int, error) {
	var firstErr error
	if c.httpClient != nil {
		body, status, err := c.getHTMLDirect(ctx, target)
		if err == nil && status == http.StatusOK && !avbaseLooksBlocked(body) {
			return body, status, nil
		}
		if err != nil {
			firstErr = err
		} else {
			firstErr = fmt.Errorf("avbase: http %d", status)
		}
	}
	// A bundled static curl passes Cloudflare where Go's TLS stack does not.
	if curlfetch.Available() {
		body, status, err := curlfetch.Fetch(ctx, target)
		if err == nil && status == http.StatusOK && !avbaseLooksBlocked(body) {
			return body, status, nil
		}
		if err != nil && firstErr == nil {
			firstErr = err
		}
	}
	if winfetch.Available() {
		status, body, err := winfetch.Get(ctx, target, util.ProxyURL())
		if err == nil && status == http.StatusOK && !avbaseLooksBlocked(body) {
			return body, status, nil
		}
		if err != nil && firstErr == nil {
			firstErr = err
		} else if err == nil && firstErr == nil {
			firstErr = fmt.Errorf("avbase: http %d", status)
		}
	}
	if avbaseFlareURL() != "" {
		body, err := fetchAVBaseViaFlareSolverr(ctx, target)
		if err == nil && !avbaseLooksBlocked(body) {
			return body, http.StatusOK, nil
		}
		if err != nil && !errors.Is(err, errFlareSolverrUnavailable) && firstErr == nil {
			firstErr = err
		} else if err == nil && firstErr == nil {
			firstErr = fmt.Errorf("avbase: blocked by cloudflare")
		}
	}
	if firstErr == nil {
		firstErr = ErrUnavailable
	}
	return nil, 0, firstErr
}

func (c *Client) getHTMLDirect(ctx context.Context, target string) ([]byte, int, error) {
	runCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()

	req, err := http.NewRequestWithContext(runCtx, http.MethodGet, target, nil)
	if err != nil {
		return nil, 0, err
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36")
	req.Header.Set("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")
	req.Header.Set("Accept-Language", "ja,en;q=0.9,zh-CN;q=0.8")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, 0, err
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	if err != nil {
		return nil, resp.StatusCode, err
	}
	return body, resp.StatusCode, nil
}

// avbaseLooksBlocked detects the Cloudflare interstitial that ships instead of
// the profile page.
func avbaseLooksBlocked(body []byte) bool {
	text := string(body)
	// Every rendered page includes Cloudflare's challenge-platform script, even
	// after passing the challenge, so only match the visible interstitial text.
	return strings.Contains(text, "Just a moment") ||
		strings.Contains(text, "Attention Required") ||
		strings.Contains(text, "Verifying you are human") ||
		strings.Contains(text, "请稍候")
}

// parseAVBaseProfileHTML extracts the profile fields from a rendered profile page.
func parseAVBaseProfileHTML(body []byte, profileURL string) (*Profile, bool) {
	html := string(body)
	fields := make(map[string]string, 8)
	for _, match := range avbaseFieldPattern.FindAllStringSubmatch(html, -1) {
		label := normalizeAVBaseText(match[1])
		value := normalizeAVBaseText(stripAVBaseTags(match[2]))
		if label != "" && value != "" {
			fields[label] = value
		}
	}
	profile := &Profile{
		BirthDate:  fields["生年月日"],
		Height:     fields["身長"],
		Size:       fields["サイズ"],
		Birthplace: fields["出身地"],
		ProfileURL: profileURL,
	}
	if match := avbaseHeadingPattern.FindStringSubmatch(html); len(match) > 1 {
		profile.JapaneseName = normalizeAVBaseText(stripAVBaseTags(match[1]))
	}
	if profile.BirthDate == "" && profile.Height == "" && profile.Size == "" {
		return nil, false
	}
	return profile, true
}

func stripAVBaseTags(value string) string {
	return avbaseTagPattern.ReplaceAllString(value, " ")
}

func normalizeAVBaseText(value string) string {
	value = strings.ReplaceAll(value, "\u00a0", " ")
	value = strings.ReplaceAll(value, "<!-- -->", "")
	return strings.Join(strings.Fields(value), " ")
}
