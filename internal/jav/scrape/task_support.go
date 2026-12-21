package scrape

import (
	"context"
	"time"
)

type codeGroup string

const (
	censoredGroup   codeGroup = "censored"
	uncensoredGroup codeGroup = "uncensored"
	fc2Group        codeGroup = "fc2"
)

func (group codeGroup) rejects(info *JavInfo) bool {
	return group == censoredGroup && info != nil && info.IsUncensored != nil && *info.IsUncensored
}

// FC2Providers returns the lookup order shared by metadata and cover downloads.
func FC2Providers() []Provider {
	return []Provider{ProviderAirAV, ProviderFreeJavBT, ProviderAvsox}
}

type movieCacheKey struct{}

// RefreshMovie bypasses cached lookups during a manual file retry.
func RefreshMovie(ctx context.Context) context.Context {
	return context.WithValue(ctx, movieCacheKey{}, true)
}

func movieRefresh(ctx context.Context) bool {
	refresh, _ := ctx.Value(movieCacheKey{}).(bool)
	return refresh
}

var _ = time.Second
