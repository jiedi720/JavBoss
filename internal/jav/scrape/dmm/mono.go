package dmm

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"javboss/internal/jav/scrape/internal/ratelimit"
	"javboss/internal/jav/scrape/metadata"
	"javboss/internal/util"
)

// DMM's DVD shop addresses a work by "cid". The cid is the lower-case label plus
// the number as printed, but a few makers register their label with a leading
// digit (STARS-061 lives under cid=1stars061, SSIS-001 under cid=ssis001). That
// digit comes from DMM's own label table, so the only reliable way to know it is
// to probe the detail page once and remember the answer.
const (
	monoDetailURLTemplate = "https://www.dmm.co.jp/mono/dvd/-/detail/=/cid=%s/"
	// Older works only exist on the rental (PPR) shop, addressed with a leading 6.
	monoRentalURLTemplate = "https://www.dmm.co.jp/rental/ppr/-/detail/=/cid=%s/"
	monoSearchURLTemplate = "https://www.dmm.co.jp/search/=/searchstr=%s/"
	monoUserAgent         = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
	monoRequestInterval   = 300 * time.Millisecond
	monoCandidateLimit    = 12
	monoCacheTTL          = 30 * 24 * time.Hour
	monoNegativeCacheTTL  = 6 * time.Hour
	monoCacheCapacity     = 4096
)

// sodLabels lists the labels known to sit under a "1" prefixed cid. Trying that
// shape first saves a round trip for the whole SOD catalogue; every other label
// is probed without a prefix first.
var sodLabels = map[string]struct{}{
	"stars": {}, "start": {}, "sdde": {}, "sdmf": {}, "sdmu": {}, "sdab": {},
	"sdjs": {}, "sdsi": {}, "sdpp": {}, "sdnm": {}, "sdog": {}, "sden": {},
	"sdhs": {}, "sdkm": {}, "sdcn": {}, "sdth": {}, "sdfk": {}, "sddl": {},
	"sdgw": {}, "sdip": {}, "sdmm": {}, "sdam": {},
}

// MonoResolver turns a work code into its DMM DVD detail URL. Results are cached
// in memory because the probe costs one or two requests per title.
type MonoResolver struct {
	client  *http.Client
	limiter *ratelimit.Limiter

	mu      sync.Mutex
	entries map[string]monoCacheEntry
}

type monoCacheEntry struct {
	url     string
	expires time.Time
}

// NewMonoResolver builds a resolver with its own connection pool and limiter.
func NewMonoResolver() *MonoResolver {
	return &MonoResolver{
		client:  util.NewHTTPClient(15 * time.Second),
		limiter: ratelimit.New(monoRequestInterval),
		entries: make(map[string]monoCacheEntry),
	}
}

var defaultMonoResolver = NewMonoResolver()

// LookupMonoURL resolves a code through the shared resolver.
func LookupMonoURL(ctx context.Context, code string) (string, error) {
	return defaultMonoResolver.Resolve(ctx, code)
}

// SearchURL is the always-valid fallback for codes DMM does not carry on DVD.
func SearchURL(code string) string {
	code = strings.TrimSpace(code)
	if code == "" {
		return ""
	}
	return fmt.Sprintf(monoSearchURLTemplate, url.QueryEscape(code))
}

// Resolve returns the canonical DMM detail URL, or metadata.ErrNotFound when no
// candidate exists.
func (r *MonoResolver) Resolve(ctx context.Context, code string) (string, error) {
	code = strings.TrimSpace(code)
	if code == "" {
		return "", metadata.ErrNotFound
	}

	key := strings.ToUpper(code)
	if url, ok := r.cached(key); ok {
		if url == "" {
			return "", metadata.ErrNotFound
		}
		return url, nil
	}

	candidates := monoCidCandidates(code)
	if len(candidates) == 0 {
		r.store(key, "", monoNegativeCacheTTL)
		return "", metadata.ErrNotFound
	}

	var lastErr error
	for _, cid := range candidates {
		if err := ctx.Err(); err != nil {
			return "", err
		}
		found, err := r.exists(ctx, cid)
		if err != nil {
			lastErr = err
			continue
		}
		if found {
			url := monoDetailURL(cid)
			r.store(key, url, monoCacheTTL)
			return url, nil
		}
	}

	r.store(key, "", monoNegativeCacheTTL)
	if lastErr != nil {
		return "", lastErr
	}
	return "", metadata.ErrNotFound
}

// monoDetailURL picks the shop that actually carries the work: cids with a
// leading 6 are rental-only titles (SNIS-166 lives at cid=6snis166).
func monoDetailURL(cid string) string {
	if strings.HasPrefix(cid, "6") {
		return fmt.Sprintf(monoRentalURLTemplate, cid)
	}
	return fmt.Sprintf(monoDetailURLTemplate, cid)
}

// exists probes the detail page. DMM answers 404 for unknown cids and 200 for
// real works, which keeps the check to a single HEAD request.
func (r *MonoResolver) exists(ctx context.Context, cid string) (bool, error) {
	if err := r.limiter.Wait(ctx); err != nil {
		return false, err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodHead, monoDetailURL(cid), nil)
	if err != nil {
		return false, err
	}
	req.Header.Set("User-Agent", monoUserAgent)
	req.Header.Set("Accept-Language", "ja-JP,ja;q=0.9")
	// Skip the age gate so the response is the product page itself.
	req.Header.Set("Cookie", "age_check_done=1; ckcy=1")

	resp, err := r.client.Do(req)
	if err != nil {
		return false, fmt.Errorf("dmm: mono cid=%s: %w", cid, err)
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.Request != nil && strings.Contains(resp.Request.URL.Path, "age_check") {
		return false, nil
	}
	switch {
	case resp.StatusCode == http.StatusOK:
		return true, nil
	case resp.StatusCode == http.StatusNotFound:
		return false, nil
	case resp.StatusCode >= 500:
		return false, fmt.Errorf("dmm: mono cid=%s status %d", cid, resp.StatusCode)
	default:
		return false, nil
	}
}

func (r *MonoResolver) cached(key string) (string, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	entry, ok := r.entries[key]
	if !ok || time.Now().After(entry.expires) {
		return "", false
	}
	return entry.url, true
}

func (r *MonoResolver) store(key, url string, ttl time.Duration) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if len(r.entries) >= monoCacheCapacity {
		now := time.Now()
		for k, entry := range r.entries {
			if now.After(entry.expires) {
				delete(r.entries, k)
			}
		}
		if len(r.entries) >= monoCacheCapacity {
			r.entries = make(map[string]monoCacheEntry)
		}
	}
	r.entries[key] = monoCacheEntry{url: url, expires: time.Now().Add(ttl)}
}

// monoCidCandidates lists the cid shapes DMM may use for a code, most likely
// first: the plain label plus the leading-digit variants.
func monoCidCandidates(code string) []string {
	normalized := strings.ToLower(strings.TrimSpace(code))
	if normalized == "" {
		return nil
	}
	// FC2 and other marketplace ids never appear on the DVD shop.
	if strings.HasPrefix(normalized, "fc2") {
		return nil
	}

	var b strings.Builder
	for _, r := range normalized {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
		}
	}
	compact := b.String()

	label, number := splitTrailingNumber(compact)
	if label == "" || number == "" {
		if compact == "" {
			return nil
		}
		return []string{compact}
	}

	base := label + number
	out := make([]string, 0, monoCandidateLimit)
	seen := map[string]struct{}{}
	add := func(value string) {
		if value == "" || len(out) >= monoCandidateLimit {
			return
		}
		if _, ok := seen[value]; ok {
			return
		}
		seen[value] = struct{}{}
		out = append(out, value)
	}

	_, sod := sodLabels[label]
	if sod {
		add("1" + base)
	}
	add(base)
	for _, prefix := range []string{"1", "2", "3", "6"} {
		add(prefix + base)
	}
	// Re-releases and some rental restocks carry a "re" suffix on the cid
	// (SDIS-004 lives at cid=1sdsi004re), so retry the same shapes with it.
	for _, cid := range append([]string(nil), out...) {
		add(cid + "re")
	}
	return out
}

// splitTrailingNumber keeps the label and its trailing digits apart so the
// candidates can be rebuilt with a prefix in front of the label.
func splitTrailingNumber(value string) (label, number string) {
	end := len(value)
	for end > 0 {
		c := value[end-1]
		if c < '0' || c > '9' {
			break
		}
		end--
	}
	return value[:end], value[end:]
}
