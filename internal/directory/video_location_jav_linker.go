package directory

import (
	"context"
	"errors"
	"path/filepath"
	"strings"
	"sync"

	"javboss/internal/common/logging"
	"javboss/internal/db"
	"javboss/internal/jav/scrape"
	"javboss/internal/jav/scrape/cover"
	"javboss/internal/jav/scrape/metadata"
	"javboss/internal/models"
	"javboss/internal/util"
)

const (
	javLinkWorkerCount = 4 // 增加worker数可能会导致首次扫描目录时jav相关查询接口严重阻塞
	javLinkQueueSize   = 4096
)

type javLinkBatch struct {
	ctx     context.Context
	tasks   chan int64
	seen    map[int64]struct{}
	mu      sync.Mutex
	closed  bool
	workers sync.WaitGroup
}

func newJavLinkBatch(ctx context.Context) *javLinkBatch {
	if ctx == nil {
		ctx = context.Background()
	}
	batch := &javLinkBatch{
		ctx:   ctx,
		tasks: make(chan int64, javLinkQueueSize),
		seen:  make(map[int64]struct{}),
	}
	for i := 0; i < javLinkWorkerCount; i++ {
		batch.workers.Add(1)
		go batch.worker()
	}
	return batch
}

func (b *javLinkBatch) Enqueue(locationID int64) {
	if b == nil || locationID <= 0 {
		return
	}

	b.mu.Lock()
	if b.closed {
		b.mu.Unlock()
		return
	}
	if _, ok := b.seen[locationID]; ok {
		b.mu.Unlock()
		return
	}
	b.seen[locationID] = struct{}{}
	progress, _ := b.ctx.Value(directoryScanProgressKey{}).(*directoryScanProgress)
	progress.record(false)
	b.mu.Unlock()

	select {
	case b.tasks <- locationID:
	case <-b.ctx.Done():
	}
}

func (b *javLinkBatch) Wait() {
	if b == nil {
		return
	}

	b.mu.Lock()
	if !b.closed {
		b.closed = true
		close(b.tasks)
	}
	b.mu.Unlock()
	b.workers.Wait()
}

func (b *javLinkBatch) worker() {
	defer b.workers.Done()
	for locationID := range b.tasks {
		if err := b.ctx.Err(); err != nil {
			return
		}
		if err := processVideoLocationJavLink(b.ctx, locationID); err != nil {
			if errors.Is(err, context.Canceled) {
				return
			}
			logging.Error("video location jav link failed location=%d err=%v", locationID, err)
		}
		if progress, _ := b.ctx.Value(directoryScanProgressKey{}).(*directoryScanProgress); progress != nil {
			// Read the persisted result: skipped/unmatched work is not a successful scrape,
			// while files whose metadata was already linked still count in this scan.
			v, err := db.Default().GetVideoForJavScan(b.ctx, locationID)
			if err != nil {
				if b.ctx.Err() == nil {
					logging.Error("read directory scrape progress failed location=%d err=%v", locationID, err)
				}
			} else if v != nil && v.JavID != nil {
				progress.record(true)
			}
		}
	}
}

func finishJavLinkBatch(batch *javLinkBatch) {
	batch.Wait()
}

func processVideoLocationJavLink(ctx context.Context, locationID int64) error {
	v, err := db.Default().GetVideoForJavScan(ctx, locationID)
	if err != nil || v == nil {
		return err
	}

	override := util.NormalizeJavScrapeOverride(v.JavScrapeOverride)
	if override == models.JavScrapeOverrideSkip {
		return nil
	}

	filename := filepath.Base(filepath.FromSlash(v.Filename))
	forcedCode := forcedJavScrapeCode(override)
	if forcedCode == "" {
		if v.JavID != nil {
			return nil
		}
		if v.DurationSec > 0 && v.DurationSec < 900 {
			return nil
		}
	} else if v.JavID != nil {
		if matchesForcedJavCode(v.JavCode, forcedCode) {
			return nil
		}
		if err := db.Default().ClearVideoLocationJavIDForVideo(ctx, v.LocationID, v.VideoID, v.UpdatedAt); err != nil {
			logging.Error("clear video location jav before forced scrape failed location=%d code=%s err=%v", v.LocationID, forcedCode, err)
			return err
		}
		v.JavID = nil
		v.JavCode = ""
	}

	candidates := javScrapeCodesForVideo(filename, forcedCode)
	if candidates.Empty() {
		return nil
	}
	localCodes := candidates.All()
	// A manual code keeps the spelling the user typed even when the provider
	// answers with a canonical form, so the existing record is found first.
	if forcedCode != "" && forcedCode != localCodes[0] {
		localCodes = append([]string{forcedCode}, localCodes...)
	}

	if linked := linkExistingJav(ctx, v, localCodes); linked {
		return nil
	}

	info, err := scrape.ResolveJavCandidates(ctx, candidates)
	if errors.Is(err, scrape.ErrNotFound) {
		return nil
	}
	if err != nil {
		return err
	}
	// Hunter/amateur codes only have their cast on av-wiki, and the regular
	// sources often return the male cast in that slot instead.
	if metadata.PrefersCastFromAVWiki(info.Code) {
		names := scrape.LookupActressNamesByCode(ctx, info.Code)
		if len(names) == 0 {
			// av-wiki has no page for every amateur code; JavDB lists the real
			// performer where the studio's own site only prints a stage name.
			names = scrape.LookupActressNamesFromJavDB(ctx, info.Code)
		}
		if len(names) > 0 {
			info.Actors = names
		}
	}
	info.Actors = scrape.FilterActorNames(info.Actors)
	info.MaleActors = scrape.FilterActorNames(info.MaleActors)
	// MGS 素人 works (SIRO-xxxx) scrape well on mgstage but it prints stage
	// names; JavDB has the real actresses.
	if metadata.PrefersCastFromJavDB(info.Code) {
		if names := scrape.LookupActressNamesFromJavDB(ctx, info.Code); len(names) > 0 {
			logging.Info("jav cast from javdb code=%s actors=%v", info.Code, names)
			info.Actors = names
		} else {
			logging.Info("jav cast javdb empty code=%s, keeping %v", info.Code, info.Actors)
		}
	}
	if _, err := db.Default().SaveJavInfoAndLinkLocationForVideo(ctx, info, v.LocationID, v.VideoID, v.UpdatedAt); err != nil {
		logging.Error("link video location->jav failed provider=%s location=%s code=%s err=%v", info.Provider.String(), filename, info.Code, err)
	} else {
		logging.Info("link video location->jav success provider=%s location=%s code=%s", info.Provider.String(), filename, info.Code)
		enqueueCover(info.Code)
	}
	return nil
}

func linkExistingJav(ctx context.Context, v *db.JavScanVideo, possibleCodes []string) bool {
	for _, code := range possibleCodes {
		// Filenames may spell the code without the maker number (LUXU-1906)
		// while the library stores the full form (259LUXU-1906).
		candidates := []string{code}
		if full := metadata.DisplayCode(code); !strings.EqualFold(full, code) {
			candidates = append(candidates, full)
		}
		if linked := linkJavByCodes(ctx, v, candidates); linked {
			return true
		}
		continue
	}
	return false
}

func linkJavByCodes(ctx context.Context, v *db.JavScanVideo, codes []string) bool {
	for _, code := range codes {
		existJav, err := db.Default().GetJavByCode(ctx, code)
		if err != nil {
			logging.Error("jav lookup existing failed location=%d code=%s err=%v", v.LocationID, code, err)
			continue
		}
		if existJav == nil {
			continue
		}
		if err := db.Default().SetVideoLocationJavIDForVideo(ctx, v.LocationID, v.VideoID, existJav.ID, v.UpdatedAt); err != nil {
			logging.Error("set video location jav failed location=%d code=%s err=%v", v.LocationID, code, err)
		} else {
			enqueueCover(existJav.Code)
		}
		return true
	}
	return false
}

func javScrapeCodesForVideo(filename, forcedCode string) util.JavCodeCandidates {
	forcedCode = strings.TrimSpace(forcedCode)
	if fc2, ok := util.NormalizeFC2Code(forcedCode); ok {
		return util.JavCodeCandidates{FC2: []string{fc2}}
	}
	if forcedCode != "" {
		// A manual code goes into the censored group only: orderedSourcesForCode
		// classifies it on its own, so an uncensored code still gets the
		// uncensored priority list without also being queried as censored.
		return util.JavCodeCandidates{Censored: []string{forcedCode}}
	}
	return util.ExtractJavCodeCandidates(filename)
}

// matchesForcedJavCode reports whether the linked code already is the forced
// one, comparing FC2 codes in their canonical form so FC2-PPV-0012345 and
// fc2ppv12345-style spellings are not re-scraped on every scan.
func matchesForcedJavCode(linked, forced string) bool {
	if strings.EqualFold(strings.TrimSpace(linked), strings.TrimSpace(forced)) {
		return true
	}
	fc2, ok := util.NormalizeFC2Code(forced)
	if !ok {
		return false
	}
	current, ok := util.NormalizeFC2Code(linked)
	return ok && current == fc2
}

func forcedJavScrapeCode(override string) string {
	override = util.NormalizeJavScrapeOverride(override)
	if override == "" || override == models.JavScrapeOverrideSkip {
		return ""
	}
	return strings.TrimSpace(strings.TrimPrefix(override, models.JavScrapeOverrideManualPrefix))
}

func enqueueCover(code string) {
	code = strings.TrimSpace(code)
	if code == "" {
		return
	}
	cover.Enqueue(code)
}

// enqueueMissingCoversForDirectory 只补充指定目录中已关联 JAV 的缺失封面。
func enqueueMissingCoversForDirectory(ctx context.Context, directoryID int64) error {
	if !cover.Enabled() {
		return nil
	}
	codes, err := db.Default().ListJavCodesForDirectory(ctx, directoryID)
	if err != nil {
		return err
	}
	for _, c := range codes {
		code := strings.TrimSpace(c)
		if code == "" {
			continue
		}
		if cover.Exists(code) {
			continue
		}
		cover.Enqueue(code)
	}
	return nil
}
