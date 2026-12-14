package scrape

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"javboss/internal/util"
)

// ResolveJavCandidates queries the default client using the automatic provider
// strategy, walking the censored, uncensored and FC2 candidate groups in order.
func ResolveJavCandidates(ctx context.Context, candidates util.JavCodeCandidates) (*JavInfo, error) {
	return defaultMetadataClient.ResolveJavCandidates(ctx, candidates)
}

// ResolveJavByCodes is the legacy two-list entry point. It keeps the old
// signature for callers that still separate the lists themselves and walks the
// censored candidates before the uncensored ones, with no FC2 group.
func ResolveJavByCodes(ctx context.Context, possibleCodes, uncensoredPossibleCodes []string) (*JavInfo, error) {
	return defaultMetadataClient.ResolveJavByCodes(ctx, possibleCodes, uncensoredPossibleCodes)
}

// ResolveJavCandidates resolves the candidates group by group: censored first,
// then uncensored, then FC2. Inside a group every code goes through the
// multi-source aggregator, which walks the configured source priority for that
// code's own category and stops as soon as the record is complete. It returns
// the first successful code. Empty results and ErrNotFound advance to the next
// candidate. Other lookup errors are collected and returned only if no lookup
// succeeds; ErrNotFound is returned when all lookups miss.
// Cancellation or expiration of ctx stops resolution immediately.
func (c *MetadataClient) ResolveJavCandidates(ctx context.Context, candidates util.JavCodeCandidates) (*JavInfo, error) {
	groups := [3][]string{candidates.Censored, candidates.Uncensored, candidates.FC2}
	return c.resolveCandidateGroups(ctx, groups[:], 1)
}

// ResolveJavByCodes resolves each candidate through the multi-source aggregator.
// It is kept for the pre-grouping call sites: the censored candidates are tried
// first, then the uncensored ones, and a code listed in both is only queried
// once.
func (c *MetadataClient) ResolveJavByCodes(ctx context.Context, possibleCodes, uncensoredPossibleCodes []string) (*JavInfo, error) {
	groups := [3][]string{possibleCodes, uncensoredPossibleCodes, nil}
	return c.resolveCandidateGroups(ctx, groups[:], 1)
}

// resolveCandidateGroups walks the candidate groups in order: censored first,
// then uncensored, then FC2. The censored group rejects records a source has
// marked as uncensored (a mirrored or mislabelled entry), while the uncensored
// and FC2 groups accept whatever they get.
func (c *MetadataClient) resolveCandidateGroups(ctx context.Context, groups [][]string, censoredGroups int) (*JavInfo, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	var failures []error
	// A filename usually yields the same code from both extraction rules; query
	// it once, in the group it was first found in.
	seen := make(map[string]struct{})
	for groupIndex, group := range groups {
		groupIsCensored := groupIndex < censoredGroups
		for _, code := range group {
			code = util.NormalizeJavCode(code)
			if code == "" {
				continue
			}
			if _, dup := seen[code]; dup {
				continue
			}
			seen[code] = struct{}{}
			info, err := c.resolveAggregated(ctx, code)
			if ctxErr := ctx.Err(); ctxErr != nil {
				return nil, ctxErr
			}
			if err != nil {
				if !errors.Is(err, ErrNotFound) {
					failures = append(failures, fmt.Errorf("resolve jav code=%s: %w", code, err))
				}
				continue
			}
			if info == nil {
				continue
			}
			// A censored code that a source reports as uncensored is not the
			// title this group is looking for; later groups may still want it.
			if groupIsCensored && ClassifyCode(code) == CodeCensored && info.IsUncensored != nil && *info.IsUncensored {
				delete(seen, code)
				continue
			}
			return info, nil
		}
	}
	if len(failures) > 0 {
		return nil, errors.Join(failures...)
	}
	return nil, ErrNotFound
}

// ProvidersForCode exposes the per-code source order so other lookups (covers,
// for instance) can start from the same sites instead of a generic list.
func ProvidersForCode(code string) []Provider { return providersForCode(code) }

func providersForCode(code string) []Provider {
	code = strings.ToUpper(strings.TrimSpace(code))
	if mgstageCodeRe.MatchString(code) {
		return []Provider{ProviderMgstage}
	}
	switch {
	case strings.HasPrefix(code, "FC2-PPV-"):
		return nil // FC2 sources come from the configured FC2 priority list.
	case strings.HasPrefix(code, "GANA-"):
		return []Provider{ProviderJavMenu, ProviderJavBus}
	case strings.HasPrefix(code, "STARS-"):
		return []Provider{ProviderJavBus, ProviderAvmoo}
	case strings.HasPrefix(code, "AP-"):
		return []Provider{ProviderAvmoo}
	default:
		return []Provider{ProviderJavBus, ProviderJavDB}
	}
}
