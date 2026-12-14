package enrichment

import (
	"context"
	"errors"
	"strings"
	"time"

	"javboss/internal/common/logging"
	"javboss/internal/db"
	"javboss/internal/jav/scrape"
)

// StartCensoredIdolEnrichment periodically enriches censored JAV idols.
func StartCensoredIdolEnrichment(ctx context.Context, interval time.Duration) {
	startPeriodicJob(ctx, interval, "censored jav idols", EnrichCensoredIdols)
}

// EnrichCensoredIdols fills missing idols from JPHoo (original names) and
// falls back to JavDatabase. Unknown censor states are treated as censored.
func EnrichCensoredIdols(ctx context.Context) error {
	return enrichCensoredIdols(ctx, scrape.LookupJavByCode)
}

func enrichCensoredIdols(ctx context.Context, lookup studioLookup) error {
	items, err := db.Default().ListJavsMissingIdols(ctx)
	if err != nil {
		return err
	}
	shuffleCandidates(items)
	for _, item := range items {
		if err := ctx.Err(); err != nil {
			return err
		}
		if (item.IsUncensored != nil && *item.IsUncensored) != false {
			continue
		}
		code := strings.TrimSpace(item.Code)
		if code == "" {
			continue
		}
		// JPHoo 给的是作品页原名，优先用它补全演员；查不到再退回 JavDatabase。
		for _, provider := range []scrape.Provider{scrape.ProviderJPHoo, scrape.ProviderJavDatabase} {
			info, err := lookup(ctx, code, provider)
			if ctxErr := ctx.Err(); ctxErr != nil {
				return ctxErr
			}
			if err != nil {
				if !errors.Is(err, scrape.ErrNotFound) {
					logging.Error("lookup jav idols failed provider=%s id=%d code=%s err=%v", provider, item.ID, code, err)
				}
				continue
			}
			if info == nil {
				continue
			}
			var names []string
			for _, name := range info.Actors {
				if name = strings.TrimSpace(name); name != "" {
					names = append(names, name)
				}
			}
			if len(names) == 0 {
				continue
			}
			if updated, err := db.Default().AppendJavIdolsIfMissingForProvider(ctx, item.ID, names, provider); err != nil {
				logging.Error("update jav idols failed provider=%s id=%d code=%s err=%v", provider, item.ID, code, err)
				continue
			} else if updated {
				logging.Info("jav idols updated provider=%s id=%d code=%s", provider, item.ID, code)
			}
			// A valid result either filled the field or an existing value was preserved.
			break
		}
	}
	return nil
}
