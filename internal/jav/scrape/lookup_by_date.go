package scrape

import (
	"context"

	"javboss/internal/jav/scrape/metadata"
)

// LookupJavByCodeAndDate requires the result to match a known UTC release date.
// It keeps dev's existing three-argument LookupJavByCode contract intact and
// applies the strict UTC-day check used by upstream's date-aware lookup, so
// callers can reject a cached/hit result that belongs to a different release.
func LookupJavByCodeAndDate(ctx context.Context, code string, provider Provider, releaseUnix int64) (*JavInfo, error) {
	info, err := LookupJavByCode(ctx, code, provider)
	if err != nil || info == nil {
		return info, err
	}
	if !metadata.MatchesReleaseDate(info.ReleaseUnix, releaseUnix) {
		return nil, ErrNotFound
	}
	return info, nil
}
