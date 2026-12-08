package api

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"javboss/internal/common/logging"
	dbpkg "javboss/internal/db"
	"javboss/internal/jav/scrape"
	"javboss/internal/jav/scrape/avwiki"
	"javboss/internal/jav/scrape/metadata"
	"javboss/internal/models"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

// Scopes accepted by the bulk rescrape action shown in the selection dialog.
const (
	bulkScrapeAll        = "all"
	bulkScrapeActresses  = "actresses"
	bulkScrapeMaleActors = "male_actors"
	bulkScrapeDesc       = "description"
	bulkScrapeSamples    = "sample_images"
)

// POST /jav/bulk-rescrape/stream rescrapes the selected titles and streams one
// NDJSON event per item so the dialog can show progress and let the user cancel
// (cancelling aborts the request, which stops the loop).
func bulkRescrapeJav(c *gin.Context) {
	var req struct {
		IDs   []int64 `json:"ids"`
		Scope string  `json:"scope"`
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 1<<20)
	if err := c.ShouldBindJSON(&req); err != nil {
		respondLocalizedError(c, http.StatusBadRequest, "刮削请求无效", "Invalid rescrape request")
		return
	}
	scope := strings.TrimSpace(req.Scope)
	switch scope {
	case bulkScrapeAll, bulkScrapeActresses, bulkScrapeMaleActors, bulkScrapeDesc, bulkScrapeSamples:
	default:
		respondLocalizedError(c, http.StatusBadRequest, "刮削范围无效", "Invalid rescrape scope")
		return
	}
	if len(req.IDs) == 0 {
		respondLocalizedError(c, http.StatusBadRequest, "没有选择作品", "No JAV items selected")
		return
	}
	if len(req.IDs) > 500 {
		req.IDs = req.IDs[:500]
	}
	extendRescrapeWriteDeadline(c)
	c.Header("Content-Type", "application/x-ndjson; charset=utf-8")
	c.Header("Cache-Control", "no-store")
	c.Header("X-Accel-Buffering", "no")
	flusher, _ := c.Writer.(http.Flusher)
	write := func(payload any) {
		data, err := json.Marshal(payload)
		if err != nil {
			return
		}
		if _, err := c.Writer.Write(append(data, '\n')); err != nil {
			return
		}
		if flusher != nil {
			flusher.Flush()
		}
	}

	write(gin.H{"type": "start", "total": len(req.IDs)})
	ok, skipped, failed := 0, 0, 0
	for index, id := range req.IDs {
		if c.Request.Context().Err() != nil {
			write(gin.H{"type": "cancelled", "ok": ok, "skipped": skipped, "failed": failed})
			return
		}
		status, code, err := rescrapeOneForBulk(c.Request.Context(), id, scope)
		message := ""
		var stored any
		if err == nil && status == "ok" {
			if fresh, getErr := dbpkg.Default().GetJav(c.Request.Context(), id, nil); getErr == nil {
				stored = fresh
			}
		}
		if err != nil {
			failed++
			message = err.Error()
			logging.Error("bulk rescrape id=%d scope=%s: %v", id, scope, err)
		} else if status == "skipped" {
			skipped++
		} else {
			ok++
		}
		write(gin.H{
			"type":    "progress",
			"index":   index + 1,
			"total":   len(req.IDs),
			"id":      id,
			"code":    code,
			"status":  status,
			"message": message,
			"ok":      ok,
			"skipped": skipped,
			"failed":  failed,
			"item":    stored,
		})
	}
	write(gin.H{"type": "done", "ok": ok, "skipped": skipped, "failed": failed})
}

// rescrapeOneForBulk runs a fresh scrape and writes the requested subset,
// skipping the write when the stored data already matches the scraped data.
func rescrapeOneForBulk(ctx context.Context, javID int64, scope string) (string, string, error) {
	item, err := dbpkg.Default().GetJav(ctx, javID, nil)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return "failed", "", errors.New("not found")
	}
	if err != nil {
		return "failed", "", err
	}
	itemCtx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()
	var info *scrape.JavInfo
	if scope == bulkScrapeMaleActors {
		// JAVDB is the only source that labels cast gender, so it is asked
		// first; the merged walk is only a fallback when it has no entry.
		info, _, err = scrape.ResolveJavWithTraceStreamFiltered(itemCtx, item.Code, []string{"javdb", "javdb-api"}, func(scrape.ScrapeEvent) {})
		if err != nil || info == nil {
			info, _, err = scrape.ResolveJavStreamNeeds(itemCtx, item.Code, false, true, func(scrape.ScrapeEvent) {})
		}
	} else {
		info, _, err = scrape.ResolveJavWithTraceStream(itemCtx, item.Code, func(scrape.ScrapeEvent) {})
	}
	if err != nil && info == nil {
		return "failed", item.Code, err
	}
	if info == nil {
		return "failed", item.Code, errors.New("empty scrape result")
	}
	// MGS 素人 works carry stage names on mgstage; JavDB has the real cast, so
	// it replaces whatever the walk found before any scope compares or saves.
	if prefersJavDBCast(item.Code) {
		if names := javdbCastNames(itemCtx, item.Code); len(names) > 0 {
			logging.Info("bulk rescrape cast from javdb code=%s actors=%v", item.Code, names)
			info.Actors = names
		}
	}
	provider := metadata.ParseProvider(int(info.Provider))
	if provider == metadata.ProviderUnknown {
		provider = metadata.ProviderManualScrape
	}
	switch scope {
	case bulkScrapeAll:
		if sameJavInfo(item, info) {
			return "skipped", item.Code, nil
		}
		if _, err := dbpkg.Default().SaveJavInfoOverwrite(itemCtx, info); err != nil {
			return "failed", item.Code, err
		}
		downloadManualJavCover(itemCtx, info)
		return "ok", item.Code, nil
	case bulkScrapeActresses, bulkScrapeMaleActors:
		female, male := splitScrapedCast(itemCtx, info)
		if scope == bulkScrapeActresses {
			// Hunter/amateur labels often list no cast upstream, and av-wiki
			// keeps it per code, so it wins for those prefixes and fills in
			// whenever the walk found nobody.
			if prefersAvWikiCast(item.Code) {
				names := avWikiCastNames(itemCtx, item.Code)
				if len(names) == 0 {
					names = javdbCastNames(itemCtx, item.Code)
				}
				if len(names) > 0 {
					female = names
				}
			}
			if len(female) == 0 {
				if names := avWikiCastNames(itemCtx, item.Code); len(names) > 0 {
					female = names
				}
			}
		}
		key, value, current := "actors", female, femaleNamesFromIdols(item)
		if scope == bulkScrapeMaleActors {
			key, value, current = "male_actors", male, maleNamesFromIdols(item)
		}
		if len(value) == 0 {
			// A source that does not list cast must not wipe what is stored.
			return "skipped", item.Code, nil
		}
		if sameNameSet(current, value) {
			return "skipped", item.Code, nil
		}
		if _, err := dbpkg.Default().ApplyJavField(itemCtx, javID, key, value, provider); err != nil {
			if errors.Is(err, dbpkg.ErrJavFieldLocked) {
				return "skipped", item.Code, nil
			}
			return "failed", item.Code, err
		}
		return "ok", item.Code, nil
	case bulkScrapeDesc:
		desc := strings.TrimSpace(info.Description)
		if desc == "" && strings.TrimSpace(item.Description) == "" {
			// The default walk stops once the core fields are in place, which can
			// leave the synopsis unset even though a later source has it.
			if full, fullErr := scrape.ResolveJavDescription(itemCtx, item.Code); fullErr == nil && full != nil {
				desc = strings.TrimSpace(full.Description)
			}
		}
		if desc == "" || strings.TrimSpace(item.Description) == desc {
			return "skipped", item.Code, nil
		}
		if _, err := dbpkg.Default().ApplyJavField(itemCtx, javID, "description", desc, provider); err != nil {
			if errors.Is(err, dbpkg.ErrJavFieldLocked) {
				return "skipped", item.Code, nil
			}
			return "failed", item.Code, err
		}
		return "ok", item.Code, nil
	case bulkScrapeSamples:
		if len(info.SampleImages) == 0 || sameSampleImages(item.SampleImages, info.SampleImages) {
			return "skipped", item.Code, nil
		}
		samples := make([]map[string]any, 0, len(info.SampleImages))
		for _, sample := range info.SampleImages {
			samples = append(samples, map[string]any{
				"thumbnail_url": sample.ThumbnailURL,
				"detail_url":    sample.DetailURL,
			})
		}
		if _, err := dbpkg.Default().ApplyJavField(itemCtx, javID, "sample_images", samples, provider); err != nil {
			return "failed", item.Code, err
		}
		return "ok", item.Code, nil
	}
	return "skipped", item.Code, nil
}

func femaleNamesFromIdols(item *models.Jav) []string {
	names := make([]string, 0, len(item.Idols))
	for _, idol := range item.Idols {
		if idol.Gender == models.ActorGenderFemale {
			names = append(names, idol.Name)
		}
	}
	return names
}

func maleNamesFromIdols(item *models.Jav) []string {
	names := make([]string, 0, len(item.Idols))
	for _, idol := range item.Idols {
		if idol.Gender == models.ActorGenderMale {
			names = append(names, idol.Name)
		}
	}
	return names
}

// sameNameSet compares two credit lists ignoring order and empty entries.
func sameNameSet(left, right []string) bool {
	normalize := func(list []string) map[string]struct{} {
		set := make(map[string]struct{}, len(list))
		for _, name := range list {
			name = strings.TrimSpace(name)
			if name != "" {
				set[name] = struct{}{}
			}
		}
		return set
	}
	a, b := normalize(left), normalize(right)
	if len(a) != len(b) {
		return false
	}
	for name := range a {
		if _, ok := b[name]; !ok {
			return false
		}
	}
	return true
}

func sameSampleImages(current models.JavSampleImages, scraped []metadata.SampleImage) bool {
	if len(current) != len(scraped) {
		return false
	}
	for i := range scraped {
		if strings.TrimSpace(current[i].DetailURL) != strings.TrimSpace(scraped[i].DetailURL) {
			return false
		}
	}
	return true
}

// sameJavInfo reports whether everything the "all" scope would write already
// matches, so the title can be skipped instead of rewritten.
func sameJavInfo(item *models.Jav, info *scrape.JavInfo) bool {
	if item == nil || info == nil {
		return false
	}
	if strings.TrimSpace(item.Title) != strings.TrimSpace(info.Title) {
		return false
	}
	if strings.TrimSpace(item.Description) != strings.TrimSpace(info.Description) {
		return false
	}
	if info.DurationMin > 0 && item.DurationMin != info.DurationMin {
		return false
	}
	if info.ReleaseUnix > 0 && item.ReleaseUnix != info.ReleaseUnix {
		return false
	}
	female, male := splitScrapedCast(context.Background(), info)
	if !sameNameSet(femaleNamesFromIdols(item), female) || !sameNameSet(maleNamesFromIdols(item), male) {
		return false
	}
	if len(info.SampleImages) > 0 && !sameSampleImages(item.SampleImages, info.SampleImages) {
		return false
	}
	return true
}

func actressNamesFromRefs(refs []avwiki.ActressRef) []string {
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
