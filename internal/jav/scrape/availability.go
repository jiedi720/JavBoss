package scrape

import (
	"context"
	"crypto/tls"
	"errors"
	"net"
	"net/url"
	"sort"
	"strings"
	"time"

	"javboss/internal/common/logging"
	"javboss/internal/util"
)

// ProviderOrigin identifies the actual origin used by a provider.
type ProviderOrigin interface{ OriginURL() string }

type AvailabilityProvider struct {
	ID             Provider            `json:"id"`
	Name           string              `json:"name"`
	Domain         string              `json:"domain"`
	Sample         string              `json:"sample"`
	BaseURL        string              `json:"base_url"`
	DefaultBaseURL string              `json:"default_base_url"`
	Configurable   bool                `json:"configurable"`
	SampleURL      string              `json:"sample_url,omitempty"`
	Category       string              `json:"category,omitempty"`
	LastResult     *AvailabilityResult `json:"last_result,omitempty"`
}

type AvailabilityResult struct {
	Provider   Provider  `json:"provider"`
	Status     string    `json:"status"`
	HTTPStatus int       `json:"http_status,omitempty"`
	ElapsedMS  int64     `json:"elapsed_ms"`
	CheckedAt  time.Time `json:"checked_at"`
}

type availabilityCacheEntry struct {
	sequence uint64
	result   AvailabilityResult
}

// InvalidateAvailabilityCache also prevents in-flight checks from restoring old results.
func InvalidateAvailabilityCache() { defaultMetadataClient.invalidateAvailabilityCache() }

func (c *MetadataClient) invalidateAvailabilityCache() {
	c.availabilityMu.Lock()
	defer c.availabilityMu.Unlock()
	c.availabilityResults = nil
}

func (c *MetadataClient) invalidateProviderAvailability(provider Provider) {
	c.availabilityMu.Lock()
	defer c.availabilityMu.Unlock()
	delete(c.availabilityResults, provider)
}

func (c *MetadataClient) cachedAvailabilityResult(provider Provider) *AvailabilityResult {
	c.availabilityMu.Lock()
	defer c.availabilityMu.Unlock()
	entry := c.availabilityResults[provider]
	if entry.result.CheckedAt.IsZero() {
		return nil
	}
	result := entry.result
	return &result
}

func (c *MetadataClient) beginAvailabilityCheck(provider Provider) uint64 {
	c.availabilityMu.Lock()
	defer c.availabilityMu.Unlock()
	if c.availabilityResults == nil {
		c.availabilityResults = make(map[Provider]availabilityCacheEntry)
	}
	c.availabilitySequence++
	entry := c.availabilityResults[provider]
	entry.sequence = c.availabilitySequence
	c.availabilityResults[provider] = entry
	return entry.sequence
}

func (c *MetadataClient) cacheAvailabilityResult(result AvailabilityResult, sequence uint64) {
	c.availabilityMu.Lock()
	defer c.availabilityMu.Unlock()
	entry, exists := c.availabilityResults[result.Provider]
	if !exists || entry.sequence != sequence {
		return
	}
	entry.result = result
	c.availabilityResults[result.Provider] = entry
}

func AvailabilityProviders() []AvailabilityProvider {
	return defaultMetadataClient.AvailabilityProviders()
}

func (c *MetadataClient) AvailabilityProviders() []AvailabilityProvider {
	c.providersMu.RLock()
	defer c.providersMu.RUnlock()
	result := make([]AvailabilityProvider, 0, len(c.providers))
	for id, implementation := range c.providers {
		if checker, ok := implementation.(ProviderOrigin); ok {
			target, err := url.Parse(checker.OriginURL())
			if err != nil || target.Hostname() == "" {
				continue
			}
			result = append(result, AvailabilityProvider{
				ID:             id,
				Name:           id.String(),
				Domain:         target.Hostname(),
				Sample:         availabilitySample(id),
				BaseURL:        configuredProviderBaseURL(id, implementation),
				DefaultBaseURL: DefaultProviderBaseURL(id),
				Configurable:   DefaultProviderBaseURL(id) != "",
				SampleURL:      availabilitySampleURL(id, availabilitySample(id)),
				Category:       availabilityCategory(id),
				LastResult:     c.cachedAvailabilityResult(id),
			})
		}
	}
	// Mirror the configured scrape priority so the panel reads top-down in the
	// same order the aggregator queries the sites. Providers outside the movie
	// priority list (actress-only sources) keep their provider id order at the end.
	order := availabilityPriorityOrder()
	sort.SliceStable(result, func(i, j int) bool {
		leftRank, leftOK := order[result[i].ID]
		rightRank, rightOK := order[result[j].ID]
		switch {
		case leftOK && rightOK:
			return leftRank < rightRank
		case leftOK:
			return true
		case rightOK:
			return false
		default:
			return result[i].ID < result[j].ID
		}
	})
	return result
}

// availabilityPriorityOrder maps providers to their position in the censored
// priority list, which is the list the settings panel shows first.
func availabilityPriorityOrder() map[Provider]int {
	order := make(map[Provider]int, len(AllSourceIDs))
	for _, source := range ResolvePriority(CodeCensored, priorityConfigFor(CodeCensored)) {
		provider, ok := ProviderForSource(source)
		if !ok {
			continue
		}
		if _, exists := order[provider]; exists {
			continue
		}
		order[provider] = len(order)
	}
	return order
}

func CheckAvailability(ctx context.Context, provider Provider) (AvailabilityResult, error) {
	return defaultMetadataClient.CheckAvailability(ctx, provider)
}

// CheckAvailability runs one complete lookup on a fresh provider and HTTP clients.
// It bypasses both lookup and URL caches, retaining only the check's summary.
func (c *MetadataClient) CheckAvailability(ctx context.Context, provider Provider) (result AvailabilityResult, err error) {
	result = AvailabilityResult{Provider: provider}
	if _, err = c.providerFor(provider); err != nil {
		return result, err
	}
	sequence := c.beginAvailabilityCheck(provider)
	callerCtx := ctx
	started := time.Now()
	var lookupErr error
	defer func() {
		result.ElapsedMS = time.Since(started).Milliseconds()
		result.CheckedAt = time.Now().UTC()
		if err != nil {
			lookupErr = err
		}
		if result.Status != "ok" {
			logAvailabilityFailure(result, lookupErr)
		}
		if result.Status != "canceled" && callerCtx.Err() == nil && err == nil {
			c.cacheAvailabilityResult(result, sequence)
		}
	}()
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	if ctx.Err() != nil {
		lookupErr = ctx.Err()
		result.Status = availabilityErrorStatus(lookupErr)
		return result, nil
	}
	probe := util.NewHTTPProbe(newProviderHTTPClient(provider))
	defer probe.Close()
	implementation, err := c.availabilityFactory(provider, probe.Client)
	if err != nil {
		return result, err
	}
	c.applyProviderBaseURL(provider, implementation)
	// Query the fresh provider directly, bypassing the metadata lookup cache.
	// Some providers need local tooling (a browser helper). Say so instead of
	// pretending the site answered with bad data.
	if checker, ok := implementation.(interface{ Available() bool }); ok && !checker.Available() {
		result.Status = "unavailable"
		return result, nil
	}
	sample := availabilitySample(provider)
	valid := false
	switch lookup := implementation.(type) {
	case MovieLookup:
		var info *JavInfo
		info, lookupErr = lookup.LookupJavByCode(ctx, sample)
		if info != nil && strings.EqualFold(strings.TrimSpace(info.Code), sample) {
			validTitle := func(title string) bool {
				title = strings.TrimSpace(title)
				return title != "" && !strings.EqualFold(title, sample)
			}
			valid = validTitle(info.Title) || validTitle(info.ZhTitle)
		}
	case SearchProbe:
		valid, lookupErr = lookup.ProbeSearch(ctx, sample)
	case ActressNameLookup:
		var info *ActressInfo
		info, lookupErr = lookup.LookupActressByName(ctx, sample)
		valid = info != nil && strings.Join(strings.Fields(info.JapaneseName), "") == sample &&
			(strings.TrimSpace(info.RomanName) != "" || info.HeightCM > 0 || info.BirthDate != 0 || info.Bust > 0 || info.Waist > 0 || info.Hips > 0 || info.Cup > 0)
	default:
		return result, ErrUnsupportedOperation
	}
	result.HTTPStatus = probe.HTTPStatus()
	switch {
	case ctx.Err() != nil:
		lookupErr = ctx.Err()
		result.Status = availabilityErrorStatus(lookupErr)
	case lookupErr == nil && valid:
		result.Status = "ok"
	case lookupErr != nil:
		result.Status = availabilityErrorStatus(lookupErr)
		if (result.Status == "invalid_response" || result.Status == "not_found") && result.HTTPStatus >= 400 {
			result.Status = "http_error"
		}
	default:
		result.Status = "invalid_response"
	}
	return result, nil
}

func logAvailabilityFailure(result AvailabilityResult, err error) {
	if result.Status == "canceled" {
		logging.Info("jav availability check canceled: provider=%s elapsed_ms=%d", result.Provider, result.ElapsedMS)
		return
	}
	status := result.Status
	if status == "" {
		status = "error"
	}
	// Request URLs may contain proxy credentials, tokens or device identities.
	// Preserve the underlying cause without logging the URL, including nested
	// url.Errors produced by proxy requests.
	for {
		var requestErr *url.Error
		if !errors.As(err, &requestErr) {
			break
		}
		err = requestErr.Err
	}
	reason := "lookup returned no matching or sufficiently complete metadata"
	if err != nil {
		reason = err.Error()
	}
	logging.Error("jav availability check failed: provider=%s status=%s http_status=%d elapsed_ms=%d err=%q",
		result.Provider, status, result.HTTPStatus, result.ElapsedMS, reason)
}

// These stable examples exercise the capability supported by each provider.
// A missing sample is reported separately from network or parsing failures.
func availabilitySample(provider Provider) string {
	switch provider {
	case ProviderJavModel:
		return "波多野結衣"
	case ProviderMinnanoAV, ProviderAVWiki, ProviderAVBase:
		return "三上悠亜"
	case ProviderAVDanyu:
		return "森林原人"
	case ProviderAvsox:
		return "030919_047"
	case ProviderMgstage:
		// MGS carries the Prestige group catalogue, not S1/IdeaPocket numbers.
		return "ABP-001"
	case ProviderCaribbeancom:
		return "040820-001"
	case Provider1Pondo:
		return "081811_158"
	case Provider10Musume:
		return "010116_01"
	case ProviderFaleno:
		return "FNS-259"
	case ProviderMachoAV:
		return "BF-557"
	case ProviderR18Dev:
		return "IPX-398"
	case ProviderAVChecker:
		return "ABP-551"
	default:
		return "SSIS-001"
	}
}

// availabilitySampleURL builds a page a person can open to inspect the sample
// code on the source itself. Providers without a stable public page return an
// empty string and the panel shows the code as plain text.
func availabilitySampleURL(provider Provider, sample string) string {
	sample = strings.TrimSpace(sample)
	if sample == "" {
		return ""
	}
	pathPart := url.PathEscape(sample)
	queryPart := url.QueryEscape(sample)
	switch provider {
	case ProviderDMM:
		return "https://www.dmm.co.jp/search/=/searchstr=" + pathPart + "/"
	case ProviderMgstage:
		return "https://www.mgstage.com/product/product_detail/" + url.PathEscape(mgstagePrefixedCode(sample)) + "/"
	case ProviderJavDB, ProviderJavDBAPI:
		return "https://javdb.com/search?q=" + queryPart + "&f=all"
	case ProviderAvmoo:
		return "https://avmoo.shop/tw/search/" + pathPart
	case ProviderAvsox:
		return "https://avsox.shop/cn/search/" + pathPart
	case ProviderCaribbeancom:
		return "https://www.caribbeancom.com/moviepages/" + sample + "/index.html"
	case Provider1Pondo:
		return "https://www.1pondo.tv/moviepages/" + sample + "/index.html"
	case Provider10Musume:
		return "https://www.10musume.com/moviepages/" + sample + "/index.html"
	case ProviderMachoAV:
		return "https://macho-av.net/" + strings.ToLower(sample) + "/"
	case ProviderAVChecker:
		return "https://av-checker.com/work/" + strings.ToLower(sample) + "/"
	case ProviderFaleno:
		slug := strings.ToLower(strings.NewReplacer("-", "", "_", "", " ", "").Replace(sample))
		return "https://faleno.jp/top/works/" + slug + "/"
	case ProviderJavBus:
		return "https://www.javbus.com/" + sample
	case ProviderJav321:
		return "https://jp.jav321.com/search?search_str=" + queryPart
	case ProviderJavDatabase:
		return "https://www.javdatabase.com/movies/" + pathPart + "/"
	case ProviderJavMenu:
		return "https://javmenu.com/" + pathPart
	case ProviderFreeJavBT:
		return "https://freejavbt.com/zh/" + pathPart
	case ProviderR18Dev:
		return "https://r18.dev/videos/vod/movies/detail/-/dvd_id=" + pathPart + "/"
	case ProviderAirAV:
		return "https://airav.io/search_result?kw=" + queryPart
	case ProviderThePornDB:
		return "https://theporndb.net/jav/" + strings.ToLower(sample)
	case ProviderJavModel:
		return "https://javmodel.com/jav/search.html?q=" + queryPart
	case ProviderMinnanoAV:
		return "https://www.minnano-av.com/search_result.php?search_scope=actress&search_word=" + queryPart
	case ProviderAVWiki:
		return "https://av-wiki.net/?s=" + queryPart
	case ProviderAVBase:
		return "https://www.avbase.net/talents/" + queryPart
	case ProviderAVDanyu:
		return "https://avdanyuwiki.com/?s=" + queryPart
	default:
		return ""
	}
}

func availabilityErrorStatus(err error) string {
	var networkError net.Error
	var dnsError *net.DNSError
	var tlsError *tls.CertificateVerificationError
	var requestError *url.Error
	switch {
	case errors.Is(err, context.Canceled):
		return "canceled"
	case errors.Is(err, context.DeadlineExceeded), errors.As(err, &networkError) && networkError.Timeout():
		return "timeout"
	case errors.As(err, &dnsError):
		return "dns_error"
	case errors.As(err, &tlsError):
		return "tls_error"
	case errors.As(err, &requestError):
		return "network_error"
	case errors.Is(err, ErrNotFound):
		return "not_found"
	case errors.Is(err, ErrAuthRequired):
		return "auth_required"
	default:
		return "invalid_response"
	}
}

// availabilityCategory groups the panel: movie sources split into censored and
// uncensored, actress profile sources get their own section, and male actor
// lookups are not probed here at all.
func availabilityCategory(provider Provider) string {
	switch provider {
	case ProviderCaribbeancom, Provider1Pondo, Provider10Musume, ProviderAvsox:
		return "uncensored"
	case ProviderJavModel, ProviderMinnanoAV, ProviderAVWiki, ProviderAVBase, ProviderAVDanyu:
		return "actress"
	default:
		return "censored"
	}
}

// SamplePageURL exposes the public page for a code on one provider.
func SamplePageURL(provider Provider, code string) string {
	return availabilitySampleURL(provider, code)
}
