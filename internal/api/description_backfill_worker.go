package api

import (
	"context"
	"strings"
	"sync"
	"time"

	"javboss/internal/common/logging"
	dbpkg "javboss/internal/db"
	"javboss/internal/jav/translation"
)

// startDescriptionBackfill keeps synopses complete without anyone opening the
// app: every few minutes it scrapes the missing source text for titles at or
// above the configured star rating, then translates whatever is still pending.
func startDescriptionBackfill(ctx context.Context) {
	go func() {
		wait := 90 * time.Second
		for {
			select {
			case <-ctx.Done():
				return
			case <-time.After(wait):
			}
			runDescriptionBackfill(ctx)
			wait = 5 * time.Minute
		}
	}()
}

// failedAt remembers titles whose sources carry no synopsis, so the worker
// does not walk every provider for them on each round.
var (
	failedMu sync.Mutex
	failedAt = map[int64]time.Time{}
)

func recentlyFailed(id int64) bool {
	failedMu.Lock()
	defer failedMu.Unlock()
	at, ok := failedAt[id]
	if !ok {
		return false
	}
	if time.Since(at) > 6*time.Hour {
		delete(failedAt, id)
		return false
	}
	return true
}

func markFailed(id int64) {
	failedMu.Lock()
	failedAt[id] = time.Now()
	failedMu.Unlock()
}

func runDescriptionBackfill(ctx context.Context) {
	cfg, err := dbpkg.Default().ListConfig(ctx)
	if err != nil {
		logging.Error("description backfill: load config: %v", err)
		return
	}
	if !translation.DescriptionEnabled(cfg) || !translation.DescriptionAutoEnabled(cfg) {
		return
	}
	minRating := translation.DescriptionMinRating(cfg)

	// Translation first: scraped text is useless until it is readable.
	if ids, err := dbpkg.Default().ListJavPendingDescriptionIDs(ctx, minRating, 40); err != nil {
		logging.Error("description backfill: list pending: %v", err)
	} else {
		for _, id := range ids {
			if ctx.Err() != nil {
				return
			}
			backfillOneTranslation(ctx, cfg, id)
		}
	}

	ids, err := dbpkg.Default().ListJavMissingDescriptionIDs(ctx, minRating, 12)
	if err != nil {
		logging.Error("description backfill: list missing: %v", err)
		return
	}
	for _, id := range ids {
		if ctx.Err() != nil {
			return
		}
		if recentlyFailed(id) {
			continue
		}
		status, code, scrapeErr := rescrapeOneForBulk(ctx, id, bulkScrapeDesc)
		if scrapeErr != nil {
			logging.Error("description backfill scrape id=%d code=%s: %v", id, code, scrapeErr)
		}
		if status != "ok" {
			markFailed(id)
		}
	}
}

func backfillOneTranslation(ctx context.Context, cfg map[string]string, id int64) {
	source, cached, _, _, _, _, err := dbpkg.Default().GetJavDescriptionSource(ctx, id)
	if err != nil || strings.TrimSpace(cached) != "" || strings.TrimSpace(source) == "" {
		return
	}
	started := time.Now()
	translated, model, err := translation.TranslateDescription(ctx, cfg, source)
	if err != nil || strings.TrimSpace(translated) == "" {
		if err != nil {
			logging.Error("description backfill translate id=%d: %v", id, err)
		}
		return
	}
	if _, err := dbpkg.Default().SaveJavDescriptionTranslation(ctx, id, source, translated, model, time.Since(started).Milliseconds()); err != nil {
		logging.Error("description backfill save id=%d: %v", id, err)
	}
}
