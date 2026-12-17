package enrichment

import (
	"context"
	"errors"
	"os"
	"strings"
	"sync"
	"time"

	"javboss/internal/common/logging"
	"javboss/internal/db"
	"javboss/internal/jav/scrape/avdanyu"
	"javboss/internal/jav/scrape/machoav"
)

const (
	// maleActorBatchSize caps how many works one run resolves through
	// AV男優まとめ, because every lookup renders a Cloudflare-protected page.
	// Keep it small: challenges are CPU-heavy and this is a background backfill.
	maleActorBatchSize = 2
	// maleActorRetryAfter keeps a work that reported no male actors from being
	// asked again on every tick of the scheduler.
	maleActorRetryAfter = 12 * time.Hour
	// maleActorLookupTimeout bounds one page render.
	maleActorLookupTimeout = 45 * time.Second
	// maleActorLookupGap spaces out consecutive lookups to stay polite.
	maleActorLookupGap = 2 * time.Second
)

var (
	maleActorAttemptedMu sync.Mutex
	maleActorAttempted   = map[string]time.Time{}
)

// StartMaleActorEnrichment periodically fills the male cast of recently
// imported works. It is intentionally independent from
// JAVBOSS_DISABLE_BACKGROUND_JOBS: scanning stays with the other instance, but
// the male cast lookup only this build knows about still needs to run.
func StartMaleActorEnrichment(ctx context.Context, interval time.Duration) {
	startPeriodicJob(ctx, interval, "jav male actors", EnrichMaleActors)
}

// EnrichMaleActors looks up works that have no male actor yet and attaches what
// AV男優まとめ reports. Newest works are handled first; codes pinned through
// JAVBOSS_MALE_ACTOR_CODES are handled before everything else.
func EnrichMaleActors(ctx context.Context) error {
	if avdanyu.CircuitOpen() {
		return nil
	}
	client := avdanyu.NewClient()
	if !client.Enabled() {
		return nil
	}

	// Read the whole missing list (no limit): works already attempted in this
	// process are skipped below, so each run moves on to the next batch and the
	// library is backfilled newest first instead of retrying the same top rows.
	items, err := db.Default().ListJavsMissingMaleActors(ctx, 0)
	if err != nil {
		return err
	}
	items = append(maleActorPinnedItems(ctx), items...)
	resolved := 0
	for _, item := range items {
		if resolved >= maleActorBatchSize {
			break
		}
		if err := ctx.Err(); err != nil {
			return err
		}
		code := strings.TrimSpace(item.Code)
		if code == "" || maleActorRecentlyAttempted(code) {
			continue
		}
		maleActorMarkAttempted(code)
		resolved++

		names := lookupMaleActorNames(ctx, client, code)
		if avdanyu.CircuitOpen() {
			logging.Info("jav male actors: avdanyu 连续失败，本轮熔断跳过剩余作品")
			break
		}
		if len(names) == 0 {
			// AV男優まとめ 没有收录时，用 macho-av 的出演名单里「非女优」的名字。
			names = lookupMaleActorNamesFromMacho(ctx, code)
		}
		if len(names) == 0 {
			logging.Info("jav male actors not reported code=%s", code)
			continue
		}
		updated, err := db.Default().AppendJavMaleActors(ctx, item.ID, names)
		if err != nil {
			logging.Error("jav male actors append failed id=%d code=%s err=%v", item.ID, code, err)
			continue
		}
		if updated {
			logging.Info("jav male actors updated id=%d code=%s actors=%v", item.ID, code, names)
		}

		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(maleActorLookupGap):
		}
	}
	return nil
}

// lookupMaleActorNamesFromMacho reads macho-av's 出演 line and keeps the names
// that are not known female idols. Requires at least one recognised actress so
// an all-unknown cast is not mistaken for an all-male one.
func lookupMaleActorNamesFromMacho(ctx context.Context, code string) []string {
	lookupCtx, cancel := context.WithTimeout(ctx, maleActorLookupTimeout)
	defer cancel()
	client := machoav.New(nil)
	info, err := client.LookupJavByCode(lookupCtx, code)
	if err != nil || info == nil || len(info.Actors) == 0 {
		return nil
	}
	known, err := db.Default().KnownFemaleIdolNames(ctx, info.Actors)
	if err != nil || len(known) == 0 {
		return nil
	}
	male := make([]string, 0, len(info.Actors))
	for _, name := range info.Actors {
		if !known[name] {
			male = append(male, name)
		}
	}
	return male
}

// maleActorPinnedItems resolves the codes listed in JAVBOSS_MALE_ACTOR_CODES
// (comma separated) so a specific work can be filled on demand.
func maleActorPinnedItems(ctx context.Context) []db.JavEnrichmentItem {
	raw := strings.TrimSpace(os.Getenv("JAVBOSS_MALE_ACTOR_CODES"))
	if raw == "" {
		return nil
	}
	codes := strings.FieldsFunc(raw, func(r rune) bool {
		return r == ',' || r == ';' || r == ' ' || r == '\n'
	})
	items := make([]db.JavEnrichmentItem, 0, len(codes))
	for _, code := range codes {
		code = strings.TrimSpace(code)
		if code == "" {
			continue
		}
		rec, err := db.Default().GetJavByCode(ctx, code)
		if err != nil || rec == nil {
			continue
		}
		items = append(items, db.JavEnrichmentItem{ID: rec.ID, Code: rec.Code, IsUncensored: rec.IsUncensored})
	}
	return items
}

// lookupMaleActorNames searches AV男優まとめ by code and keeps only the entry
// that matches this work.
func lookupMaleActorNames(ctx context.Context, client *avdanyu.Client, code string) []string {
	lookupCtx, cancel := context.WithTimeout(ctx, maleActorLookupTimeout)
	defer cancel()

	result, err := client.Lookup(lookupCtx, code)
	if err != nil {
		if errors.Is(err, avdanyu.ErrCircuitOpen) {
			return nil
		}
		logging.Error("jav male actors lookup failed code=%s err=%v", code, err)
		return nil
	}
	return maleActorNamesFromResult(result, code)
}

// maleActorNamesFromResult picks the actors of the work whose code matches.
// A single-entry response is accepted as-is: the site returns one result for an
// exact code search even when the stored code carries an extra prefix.
func maleActorNamesFromResult(result *avdanyu.Result, code string) []string {
	if result == nil || len(result.Works) == 0 {
		return nil
	}
	want := normalizeMaleActorCode(code)
	var matched []string
	for _, work := range result.Works {
		names := cleanMaleActorNames(work.Actors)
		if len(names) == 0 {
			continue
		}
		if codesMatch(normalizeMaleActorCode(work.Code), want) {
			matched = append(matched, names...)
		}
	}
	if len(matched) == 0 && len(result.Works) == 1 {
		matched = cleanMaleActorNames(result.Works[0].Actors)
	}
	names := cleanMaleActorNames(matched)
	if len(names) == 0 {
		return nil
	}
	return names
}

func codesMatch(candidate, want string) bool {
	if candidate == "" || want == "" {
		return false
	}
	if candidate == want {
		return true
	}
	// Stored codes may drop or add the maker prefix (LUXU-1905 / 259LUXU-1905).
	if len(candidate) >= 5 && len(want) >= 5 {
		return strings.HasSuffix(candidate, want) || strings.HasSuffix(want, candidate)
	}
	return false
}

func normalizeMaleActorCode(code string) string {
	var out strings.Builder
	for _, r := range strings.ToUpper(strings.TrimSpace(code)) {
		if (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') {
			out.WriteRune(r)
		}
	}
	return out.String()
}

func cleanMaleActorNames(names []string) []string {
	seen := map[string]struct{}{}
	out := make([]string, 0, len(names))
	for _, name := range names {
		name = strings.TrimSpace(name)
		if name == "" || strings.HasPrefix(name, "出演") {
			continue
		}
		// A merged row ("大沢真司 黒田将稔") must never be stored as one actor,
		// whatever source it came from. Names in this list never contain spaces,
		// so splitting on them is safe.
		parts := strings.Fields(name)
		if len(parts) == 0 {
			continue
		}
		for _, part := range parts {
			if _, ok := seen[part]; ok {
				continue
			}
			seen[part] = struct{}{}
			out = append(out, part)
		}
	}
	// Drop entries that merely concatenate two of the other names, in case the
	// page repeated the cast as one space separated run.
	return avdanyu.CollapseCombinedNames(out)
}

func maleActorRecentlyAttempted(code string) bool {
	key := normalizeMaleActorCode(code)
	if key == "" {
		return false
	}
	now := time.Now()
	maleActorAttemptedMu.Lock()
	defer maleActorAttemptedMu.Unlock()
	for original, at := range maleActorAttempted {
		if now.Sub(at) > maleActorRetryAfter {
			delete(maleActorAttempted, original)
		}
	}
	at, ok := maleActorAttempted[key]
	return ok && now.Sub(at) <= maleActorRetryAfter
}

func maleActorMarkAttempted(code string) {
	key := normalizeMaleActorCode(code)
	if key == "" {
		return
	}
	maleActorAttemptedMu.Lock()
	maleActorAttempted[key] = time.Now()
	maleActorAttemptedMu.Unlock()
}

// MaleActorsByCode resolves the male cast of one work through AV男優まとめ.
// Callers use it when the normal scrape sources do not carry the cast.
func MaleActorsByCode(ctx context.Context, code string) []string {
	code = strings.TrimSpace(code)
	if code == "" {
		return nil
	}
	client := avdanyu.NewClient()
	if !client.Enabled() {
		return nil
	}
	return lookupMaleActorNames(ctx, client, code)
}
