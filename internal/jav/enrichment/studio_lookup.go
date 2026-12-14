package enrichment

import (
	"context"
	"errors"
	"strings"
	"sync"

	"javboss/internal/common/logging"
	"javboss/internal/db"
	"javboss/internal/jav/scrape"
)

// studioLookup is the per-provider movie lookup used by the studio jobs.
type studioLookup = func(context.Context, string, scrape.Provider) (*scrape.JavInfo, error)

// lookupStudioName asks one provider for the movie's studio name. Failures are
// logged and treated as "no answer" so the other slot can still fill the field.
func lookupStudioName(ctx context.Context, item db.JavEnrichmentItem, provider scrape.Provider, lookup studioLookup) string {
	code := strings.TrimSpace(item.Code)
	if code == "" || ctx.Err() != nil {
		return ""
	}
	info, err := lookup(ctx, code, provider)
	if err != nil {
		if ctx.Err() == nil && !errors.Is(err, scrape.ErrNotFound) {
			logging.Error("lookup jav studio failed provider=%s id=%d code=%s err=%v", provider, item.ID, code, err)
		}
		return ""
	}
	if info == nil {
		return ""
	}
	return strings.TrimSpace(info.Studio)
}

func enrichJavStudio(ctx context.Context, item db.JavEnrichmentItem, providers []scrape.Provider, lookup studioLookup) error {
	code := strings.TrimSpace(item.Code)
	if code == "" {
		return nil
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	// Each provider writes its own slot so name priority is independent of
	// response order. Only one movie's providers are in flight at a time.
	names := make([]string, len(providers))
	var pending sync.WaitGroup
	for i, provider := range providers {
		pending.Add(1)
		go func() {
			defer pending.Done()
			names[i] = lookupStudioName(ctx, item, provider, lookup)
		}()
	}
	pending.Wait()
	return saveStudioNames(ctx, item, names)
}

// saveStudioNames only fills a missing studio link; it never renames, aliases
// or merges existing studios.
func saveStudioNames(ctx context.Context, item db.JavEnrichmentItem, names []string) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if updated, err := db.Default().ReconcileJavStudioNames(ctx, item, names); err != nil {
		return err
	} else if updated {
		logging.Info("jav studio filled id=%d code=%s names=%q", item.ID, item.Code, names)
	}
	return nil
}
