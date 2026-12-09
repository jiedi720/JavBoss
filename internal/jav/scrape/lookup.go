package scrape

import (
	"context"
	"fmt"
	"strings"

	"javboss/internal/common/logging"
	"javboss/internal/jav/scrape/avwiki"
	"javboss/internal/jav/scrape/dmm"
	"javboss/internal/jav/scrape/javdb"
	"javboss/internal/jav/scrape/machoav"
	"javboss/internal/jav/scrape/mgstage"
)

// LookupJavByCode queries the default client.
func LookupJavByCode(ctx context.Context, code string, provider Provider) (*JavInfo, error) {
	return defaultMetadataClient.LookupJavByCode(ctx, code, provider)
}

func (c *MetadataClient) LookupJavByCode(ctx context.Context, code string, provider Provider) (*JavInfo, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	implementation, err := c.providerFor(provider)
	if err != nil {
		return nil, err
	}
	lookup, ok := implementation.(MovieLookup)
	if !ok {
		return nil, fmt.Errorf("%s: lookup_jav: %w", provider, ErrUnsupportedOperation)
	}
	input := code
	if provider == ProviderMgstage {
		input = mgstagePrefixedCode(input)
	}
	key := providerLookupCacheKey(provider, implementation, "lookup_jav", input)
	if cached, ok, err := lookupCacheGet[JavInfo](c, key); ok {
		return cached, err
	}
	result, err := lookup.LookupJavByCode(ctx, input)
	cacheableLookupResult(c, key, result, err)
	return result, err
}

// LookupActressByCode queries the default client.
func LookupActressByCode(ctx context.Context, code string, provider Provider) (*ActressInfo, error) {
	return defaultMetadataClient.LookupActressByCode(ctx, code, provider)
}

func (c *MetadataClient) LookupActressByCode(ctx context.Context, code string, provider Provider) (*ActressInfo, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	implementation, err := c.providerFor(provider)
	if err != nil {
		return nil, err
	}
	lookup, ok := implementation.(ActressCodeLookup)
	if !ok {
		return nil, fmt.Errorf("%s: lookup_actress_code: %w", provider, ErrUnsupportedOperation)
	}
	key := providerLookupCacheKey(provider, implementation, "lookup_actress_code", code)
	if cached, ok, err := lookupCacheGet[ActressInfo](c, key); ok {
		return cached, err
	}
	result, err := lookup.LookupActressByCode(ctx, code)
	cacheableLookupResult(c, key, result, err)
	return result, err
}

// LookupActressByJapaneseName queries the default client.
func LookupActressByJapaneseName(ctx context.Context, name string, provider Provider) (*ActressInfo, error) {
	return defaultMetadataClient.LookupActressByJapaneseName(ctx, name, provider)
}

func (c *MetadataClient) LookupActressByJapaneseName(ctx context.Context, name string, provider Provider) (*ActressInfo, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	implementation, err := c.providerFor(provider)
	if err != nil {
		return nil, err
	}
	lookup, ok := implementation.(ActressNameLookup)
	if !ok {
		return nil, fmt.Errorf("%s: lookup_actress_name: %w", provider, ErrUnsupportedOperation)
	}
	key := providerLookupCacheKey(provider, implementation, "lookup_actress_name", name)
	if cached, ok, err := lookupCacheGet[ActressInfo](c, key); ok {
		return cached, err
	}
	result, err := lookup.LookupActressByName(ctx, name)
	cacheableLookupResult(c, key, result, err)
	return result, err
}

// LookupActressURLByCodeAndName queries the default client.
func LookupActressURLByCodeAndName(ctx context.Context, code, name string, provider Provider) (string, error) {
	return defaultMetadataClient.LookupActressURLByCodeAndName(ctx, code, name, provider)
}

func (c *MetadataClient) LookupActressURLByCodeAndName(ctx context.Context, code, name string, provider Provider) (string, error) {
	if err := ctx.Err(); err != nil {
		return "", err
	}
	implementation, err := c.providerFor(provider)
	if err != nil {
		return "", err
	}
	lookup, ok := implementation.(ActressURLLookup)
	if !ok {
		return "", fmt.Errorf("%s: lookup_actress_url_code_name: %w", provider, ErrUnsupportedOperation)
	}
	input := strings.ToUpper(strings.TrimSpace(code)) + "|" + strings.Join(strings.Fields(name), " ")
	key := providerLookupCacheKey(provider, implementation, "lookup_actress_url_code_name", input)
	if cached, ok, err := lookupCacheGet[string](c, key); ok {
		if cached == nil {
			return "", err
		}
		return *cached, err
	}
	result, err := lookup.LookupActressURLByCodeAndName(ctx, code, name)
	cacheableLookupResult(c, key, result, err)
	return result, err
}

// LookupSeriesURLByCode queries the default client.
func LookupSeriesURLByCode(ctx context.Context, code string, provider Provider) (string, error) {
	return defaultMetadataClient.LookupSeriesURLByCode(ctx, code, provider)
}

func (c *MetadataClient) LookupSeriesURLByCode(ctx context.Context, code string, provider Provider) (string, error) {
	if err := ctx.Err(); err != nil {
		return "", err
	}
	implementation, err := c.providerFor(provider)
	if err != nil {
		return "", err
	}
	lookup, ok := implementation.(SeriesURLLookup)
	if !ok {
		return "", fmt.Errorf("%s: lookup_series_url: %w", provider, ErrUnsupportedOperation)
	}
	key := providerLookupCacheKey(provider, implementation, "lookup_series_url", code)
	if cached, ok, err := lookupCacheGet[string](c, key); ok {
		if cached == nil {
			return "", err
		}
		return *cached, err
	}
	result, err := lookup.LookupSeriesURLByCode(ctx, code)
	cacheableLookupResult(c, key, result, err)
	return result, err
}

// LookupStudioURLByCode queries the default client.
func LookupStudioURLByCode(ctx context.Context, code string, provider Provider) (string, error) {
	return defaultMetadataClient.LookupStudioURLByCode(ctx, code, provider)
}

func (c *MetadataClient) LookupStudioURLByCode(ctx context.Context, code string, provider Provider) (string, error) {
	if err := ctx.Err(); err != nil {
		return "", err
	}
	implementation, err := c.providerFor(provider)
	if err != nil {
		return "", err
	}
	lookup, ok := implementation.(StudioURLLookup)
	if !ok {
		return "", fmt.Errorf("%s: lookup_studio_url: %w", provider, ErrUnsupportedOperation)
	}
	key := providerLookupCacheKey(provider, implementation, "lookup_studio_url", code)
	if cached, ok, err := lookupCacheGet[string](c, key); ok {
		if cached == nil {
			return "", err
		}
		return *cached, err
	}
	result, err := lookup.LookupStudioURLByCode(ctx, code)
	cacheableLookupResult(c, key, result, err)
	return result, err
}

// LookupMovieURLByCode resolves a provider's movie page. JavDB may return its search page for ambiguous results.
func (c *MetadataClient) LookupMovieURLByCode(ctx context.Context, code string, provider Provider) (string, error) {
	if err := ctx.Err(); err != nil {
		return "", err
	}
	implementation, err := c.providerFor(provider)
	if err != nil {
		return "", err
	}
	lookup, ok := implementation.(MovieURLLookup)
	if !ok {
		return "", fmt.Errorf("%s: movie url: %w", provider, ErrUnsupportedOperation)
	}
	return lookup.LookupMovieURLByCode(ctx, code)
}
func LookupJavDBURLByCode(ctx context.Context, code string) (string, error) {
	return defaultMetadataClient.LookupMovieURLByCode(ctx, code, ProviderJavDB)
}
func LookupAvsoxURLByCode(ctx context.Context, code string) (string, error) {
	return defaultMetadataClient.LookupMovieURLByCode(ctx, code, ProviderAvsox)
}

// LookupDMMURLByCode resolves the DMM DVD detail page for a code. The cid needs
// a maker specific prefix, so the resolver probes and caches it instead of
// guessing from the code alone.
func LookupDMMURLByCode(ctx context.Context, code string) (string, error) {
	return dmm.LookupMonoURL(ctx, code)
}

// DMMSearchURLByCode is the fallback link when DMM has no DVD entry for a code.
func DMMSearchURLByCode(code string) string {
	return dmm.SearchURL(code)
}

// LookupMgstageURLByCode resolves the MGS動画 product page for a code.
func LookupMgstageURLByCode(ctx context.Context, code string) (string, error) {
	return mgstage.LookupURL(ctx, mgstagePrefixedCode(code))
}

// MgstageSearchURLByCode is the fallback link when MGS動画 has no such product.
func MgstageSearchURLByCode(code string) string {
	return mgstage.SearchURL(mgstagePrefixedCode(code))
}
func FetchJavBusGenreCategories(ctx context.Context) ([]JavBusGenreCategory, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	implementation, err := defaultMetadataClient.providerFor(ProviderJavBus)
	if err != nil {
		return nil, err
	}
	lookup, ok := implementation.(GenreCategoryLookup)
	if !ok {
		return nil, ErrUnsupportedOperation
	}
	return lookup.FetchGenreCategories(ctx)
}

// LookupActressRefsByCode lists the actresses credited on a work. AV Wiki is the
// only provider exposing the credit list of a work page, so the call is scoped to
// that provider instead of going through the generic metadata interface.
func LookupActressRefsByCode(ctx context.Context, code string) ([]avwiki.ActressRef, error) {
	return defaultMetadataClient.LookupActressRefsByCode(ctx, code)
}

func (c *MetadataClient) LookupActressRefsByCode(ctx context.Context, code string) ([]avwiki.ActressRef, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	implementation, err := c.providerFor(ProviderAVWiki)
	if err != nil {
		return nil, err
	}
	client, ok := implementation.(*avwiki.AVWikiClient)
	if !ok {
		return nil, ErrUnsupportedOperation
	}
	refs, err := client.LookupActressesByCode(ctx, code)
	if err != nil {
		return nil, err
	}
	if len(refs) == 0 {
		return nil, ErrNotFound
	}
	return refs, nil
}

// lookupJavByCodeFresh queries the provider without reading the metadata cache.
// A manual rescrape must hit the sites, yet the fresh answer should still
// replace whatever the cache held.
func (c *MetadataClient) lookupJavByCodeFresh(ctx context.Context, code string, provider Provider) (*JavInfo, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	implementation, err := c.providerFor(provider)
	if err != nil {
		return nil, err
	}
	lookup, ok := implementation.(MovieLookup)
	if !ok {
		return nil, fmt.Errorf("%s: lookup_jav: %w", provider, ErrUnsupportedOperation)
	}
	result, err := lookup.LookupJavByCode(ctx, code)
	if err == nil {
		key := lookupCacheKey(provider, "lookup_jav", code)
		cacheableLookupResult(c, key, result, err)
	}
	return result, err
}

// SetJavDBCookie forwards a signed-in javdb.com cookie to the javdb provider.
func SetJavDBCookie(value string) {
	javdb.SetCookie(value)
}

// SetMachoAVCookie stores the wssplashchk cookie macho-av expects; empty clears it.
func SetMachoAVCookie(value string) {
	machoav.SetCookie(value)
}

// CheckJavDBCookie runs one real javdb search so the settings page can report
// whether a cookie is accepted.
func CheckJavDBCookie(ctx context.Context, cookie string) javdb.CookieCheck {
	return javdb.CheckCookie(ctx, ProviderBaseURL(ProviderJavDB), cookie)
}

// LookupActressNamesByCode returns the actress names av-wiki lists for a code.
// LookupActressNamesFromJavDB returns the actresses JavDB lists for a code.
// Used for MGS 素人 titles, whose own site ships stage names instead of the
// real performer names.
func LookupActressNamesFromJavDB(ctx context.Context, code string) []string {
	info, err := LookupJavByCode(ctx, code, ProviderJavDB)
	if err != nil || info == nil {
		return nil
	}
	names := make([]string, 0, len(info.Actors))
	seen := map[string]bool{}
	for _, actor := range info.Actors {
		name := strings.TrimSpace(actor)
		if name == "" || seen[name] {
			continue
		}
		seen[name] = true
		names = append(names, name)
	}
	return FilterActorNames(names)
}

// LookupJavByCodeFresh is LookupJavByCode without the lookup cache. Cached
// entries written before JavDB split the cast by gender carry the actresses but
// no male list, so a male-actor request must never be answered from cache.
func LookupJavByCodeFresh(ctx context.Context, code string, provider Provider) (*JavInfo, error) {
	implementation, err := defaultMetadataClient.providerFor(provider)
	if err != nil {
		return nil, err
	}
	lookup, ok := implementation.(MovieLookup)
	if !ok {
		return nil, fmt.Errorf("%s: lookup_jav: %w", provider, ErrUnsupportedOperation)
	}
	input := code
	if provider == ProviderMgstage {
		input = mgstagePrefixedCode(input)
	}
	return lookup.LookupJavByCode(ctx, input)
}

// LookupMaleActorsFromJavDB asks JavDB for one code's male cast. JavDB is the
// only source that marks performer gender, and the list only exists on its
// detail page, so this goes straight to the provider instead of the aggregate
// walk (which may stop on a search-level result without the male cast).
func LookupMaleActorsFromJavDB(ctx context.Context, code string) []string {
	info, err := LookupJavByCodeFresh(ctx, code, ProviderJavDB)
	if err != nil || info == nil {
		logging.Info("javdb male lookup code=%s err=%v", code, err)
		return nil
	}
	logging.Info("javdb male lookup code=%s actors=%v male=%v", code, info.Actors, info.MaleActors)
	names := make([]string, 0, len(info.MaleActors))
	seen := map[string]bool{}
	for _, actor := range info.MaleActors {
		name := strings.TrimSpace(actor)
		if name == "" || seen[name] {
			continue
		}
		seen[name] = true
		names = append(names, name)
	}
	return FilterActorNames(names)
}

func LookupActressNamesByCode(ctx context.Context, code string) []string {
	refs, err := LookupActressRefsByCode(ctx, code)
	if err != nil {
		return nil
	}
	names := make([]string, 0, len(refs))
	seen := map[string]bool{}
	for _, ref := range refs {
		name := strings.TrimSpace(ref.Name)
		if name == "" || seen[name] {
			continue
		}
		seen[name] = true
		names = append(names, name)
	}
	return names
}
