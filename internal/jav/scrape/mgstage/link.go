package mgstage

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

// MGStage product ids are the printed code (ABP-466 -> /product/product_detail/ABP-466/),
// but the amateur/own-label series glue the maker number in front (259LUXU-1903,
// 390JAC-068). Unknown codes are not on the shop at all, so the link resolver
// probes the detail page once and remembers whether it exists.
const (
	detailURLTemplate = "https://www.mgstage.com/product/product_detail/%s/"
	searchURLTemplate = "https://www.mgstage.com/search/cSearch.php?search_word=%s"

	linkRequestInterval = 300 * time.Millisecond
	linkCacheTTL        = 30 * 24 * time.Hour
	linkNegativeTTL     = 6 * time.Hour
	linkCacheCapacity   = 4096
)

// LinkResolver maps a work code to its MGS動画 product page.
type LinkResolver struct {
	client  *http.Client
	limiter *ratelimit.Limiter

	mu      sync.Mutex
	entries map[string]linkCacheEntry
}

type linkCacheEntry struct {
	url     string
	expires time.Time
}

// NewLinkResolver builds a resolver with its own connection pool.
func NewLinkResolver() *LinkResolver {
	client := util.NewHTTPClient(15 * time.Second)
	// MGStage answers 302 for unknown products, so redirects must be visible
	// instead of being followed into the search page (which would look like a hit).
	client.CheckRedirect = func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	}
	return &LinkResolver{
		client:  client,
		limiter: ratelimit.New(linkRequestInterval),
		entries: make(map[string]linkCacheEntry),
	}
}

var defaultLinkResolver = NewLinkResolver()

// LookupURL resolves a code through the shared resolver.
func LookupURL(ctx context.Context, code string) (string, error) {
	return defaultLinkResolver.Resolve(ctx, code)
}

// SearchURL is the fallback for codes MGS動画 does not carry.
func SearchURL(code string) string {
	code = strings.TrimSpace(code)
	if code == "" {
		return ""
	}
	return fmt.Sprintf(searchURLTemplate, url.QueryEscape(code))
}

// Resolve returns the product page URL, or metadata.ErrNotFound when the shop
// has no entry for the code.
func (r *LinkResolver) Resolve(ctx context.Context, code string) (string, error) {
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

	candidates := DetailCandidates(code)
	if len(candidates) == 0 {
		r.store(key, "", linkNegativeTTL)
		return "", metadata.ErrNotFound
	}

	var lastErr error
	for _, id := range candidates {
		if err := ctx.Err(); err != nil {
			return "", err
		}
		found, err := r.exists(ctx, id)
		if err != nil {
			lastErr = err
			continue
		}
		if found {
			url := fmt.Sprintf(detailURLTemplate, id)
			r.store(key, url, linkCacheTTL)
			return url, nil
		}
	}

	r.store(key, "", linkNegativeTTL)
	if lastErr != nil {
		return "", lastErr
	}
	return "", metadata.ErrNotFound
}

// exists probes the product page. MGStage answers 200 for a real product and
// redirects (302) for anything unknown.
func (r *LinkResolver) exists(ctx context.Context, id string) (bool, error) {
	if err := r.limiter.Wait(ctx); err != nil {
		return false, err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodHead, fmt.Sprintf(detailURLTemplate, id), nil)
	if err != nil {
		return false, err
	}
	req.Header.Set("User-Agent", mgstageUA)
	req.Header.Set("Accept-Language", "ja")
	// adc=1 acknowledges the age gate so the product page renders.
	req.Header.Set("Cookie", "adc=1")

	resp, err := r.client.Do(req)
	if err != nil {
		return false, fmt.Errorf("mgstage: detail %s: %w", id, err)
	}
	defer func() { _ = resp.Body.Close() }()

	switch {
	case resp.StatusCode == http.StatusOK:
		return true, nil
	case resp.StatusCode >= 300 && resp.StatusCode < 400:
		return false, nil
	case resp.StatusCode >= 500:
		return false, fmt.Errorf("mgstage: detail %s status %d", id, resp.StatusCode)
	default:
		return false, nil
	}
}

func (r *LinkResolver) cached(key string) (string, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	entry, ok := r.entries[key]
	if !ok || time.Now().After(entry.expires) {
		return "", false
	}
	return entry.url, true
}

func (r *LinkResolver) store(key, url string, ttl time.Duration) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if len(r.entries) >= linkCacheCapacity {
		now := time.Now()
		for k, entry := range r.entries {
			if now.After(entry.expires) {
				delete(r.entries, k)
			}
		}
		if len(r.entries) >= linkCacheCapacity {
			r.entries = make(map[string]linkCacheEntry)
		}
	}
	r.entries[key] = linkCacheEntry{url: url, expires: time.Now().Add(ttl)}
}

// DetailCandidates renders the product ids MGStage may use for a code, most
// likely first: the plain code, then the maker prefixed variant.
func DetailCandidates(code string) []string {
	normalized := strings.ToUpper(strings.TrimSpace(code))
	normalized = strings.NewReplacer(" ", "", "_", "").Replace(normalized)
	base := normalizeDetailCode(normalized)
	if base == "" {
		return nil
	}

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

	// Codes stored without the separator still need the printed shape.
	plain := base
	if split := splitCode(base); split != "" {
		plain = split
		add(split)
	} else {
		add(base)
	}

	label := plain
	if idx := strings.Index(plain, "-"); idx > 0 {
		label = plain[:idx]
	}
	if prefix, ok := metadata.MakerPrefix(label); ok {
		add(prefix + plain)
	}
	return out
}

// normalizeDetailCode keeps the printed shape (label-number) and drops anything
// that cannot appear in a product id.
func normalizeDetailCode(value string) string {
	var b strings.Builder
	for _, r := range value {
		if (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '-' {
			b.WriteRune(r)
		}
	}
	return strings.Trim(b.String(), "-")
}

// splitCode inserts the missing hyphen before the trailing digits: ABP466 ->
// ABP-466. Codes that already contain one are returned unchanged.
func splitCode(value string) string {
	if strings.Contains(value, "-") {
		return value
	}
	end := len(value)
	for end > 0 && value[end-1] >= '0' && value[end-1] <= '9' {
		end--
	}
	if end == 0 || end == len(value) {
		return ""
	}
	return value[:end] + "-" + value[end:]
}
