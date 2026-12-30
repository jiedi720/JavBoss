package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"javboss/internal/common"
	"javboss/internal/common/logging"
	dbpkg "javboss/internal/db"
	"javboss/internal/jav/enrichment"
	"javboss/internal/jav/scrape"
	"javboss/internal/jav/scrape/avchecker"
	"javboss/internal/jav/scrape/cover"
	"javboss/internal/jav/scrape/machoav"
	"javboss/internal/models"
	"javboss/internal/util"
)

// rescrapeTimeout bounds one preview so a slow source cannot hang the request
// for minutes; the walk stops early anyway once the record is complete.
const rescrapeTimeout = 3 * time.Minute

// rescrapeFieldOrder fixes the row order on the rescrape page. Every row is
// returned even when no source filled it, so a missing synopsis shows up as an
// empty row instead of disappearing.
var rescrapeFieldOrder = []string{
	"title", "zh_title", "description", "studio", "series",
	"release_unix", "duration_min", "is_uncensored",
	"actors", "male_actors", "tags", "cover", "sample_images",
}

// rescrapeField is one row of the detail table: which source supplied it.
type rescrapeField struct {
	Key       string `json:"key"`
	Source    string `json:"source"`
	Value     any    `json:"value"`
	HasData   bool   `json:"has_data"`
	SourceURL string `json:"source_url,omitempty"`
}

// rescrapeResponse powers the rescrape detail page.
type rescrapeResponse struct {
	Code string `json:"code"`
	// CoverExists reports whether a cover file is already on disk, so the page
	// can label an existing cover as an update instead of a new one.
	CoverExists bool `json:"cover_exists"`
	// CoverSame / SamplesSame mean the scraped images match what is already in
	// the library by byte size, so the page can label them unchanged.
	CoverSame   bool            `json:"cover_same"`
	SamplesSame bool            `json:"samples_same"`
	Fields      []rescrapeField `json:"fields"`
	// StoredTags holds the tag names this work already has from scrape sources.
	// Hand-added tags are excluded, so the page can tell "changed" apart from
	// "the scrape simply never provides this manual tag".
	StoredTags []string           `json:"stored_tags"`
	Logs       []scrape.SourceLog `json:"logs"`
	Info       *scrape.JavInfo    `json:"info"`
}

// rescrapeJav runs a fresh priority walk for one stored item without saving.
func rescrapeJav(c *gin.Context) {
	item, ok := loadJavForRescrape(c)
	if !ok {
		return
	}
	extendRescrapeWriteDeadline(c)
	info, trace, err := scrape.ResolveJavWithTrace(contextWithRescrapeTimeout(c), item.Code)
	if err != nil && info == nil {
		if errors.Is(err, scrape.ErrNotFound) {
			respondLocalizedError(c, http.StatusNotFound, "没有站点能刮削到这个番号", "No source returned this code")
			return
		}
		logging.Error("rescrape preview code=%s: %v", item.Code, err)
		respondLocalizedError(c, http.StatusBadGateway, "刮削失败，请查看刮削日志", "Scrape failed, check the log")
		return
	}
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, buildRescrapeResponse(c.Request.Context(), item, info, trace))
}

// applyRescrapeJav scrapes again and writes every field into the library.
func applyRescrapeJav(c *gin.Context) {
	item, ok := loadJavForRescrape(c)
	if !ok {
		return
	}
	extendRescrapeWriteDeadline(c)
	info, trace, err := scrape.ResolveJavWithTrace(contextWithRescrapeTimeout(c), item.Code)
	if err != nil && info == nil {
		if errors.Is(err, scrape.ErrNotFound) {
			respondLocalizedError(c, http.StatusNotFound, "没有站点能刮削到这个番号", "No source returned this code")
			return
		}
		logging.Error("rescrape apply code=%s: %v", item.Code, err)
		respondLocalizedError(c, http.StatusBadGateway, "刮削失败，请查看刮削日志", "Scrape failed, check the log")
		return
	}
	updated, err := dbpkg.Default().SaveJavInfoOverwrite(c.Request.Context(), info)
	if err != nil {
		logging.Error("rescrape save code=%s: %v", item.Code, err)
		respondLocalizedError(c, http.StatusInternalServerError, "保存刮削结果失败", "Failed to save scraped data")
		return
	}
	stored, err := dbpkg.Default().GetJav(c.Request.Context(), updated.ID, nil)
	if err != nil {
		stored = updated
	}
	// A rescrape save is the moment the cover should follow the metadata.
	downloadManualJavCover(c.Request.Context(), info)
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, gin.H{
		"item":  stored,
		"trace": buildRescrapeResponse(c.Request.Context(), item, info, trace),
	})
}

// applyRescrapeFieldRequest carries one row from the detail table.
type applyRescrapeFieldRequest struct {
	Key    string `json:"key"`
	Value  any    `json:"value"`
	Source string `json:"source"`
}

// applyRescrapeField saves a single row without touching the rest of the record.
func applyRescrapeField(c *gin.Context) {
	item, ok := loadJavForRescrape(c)
	if !ok {
		return
	}
	extendRescrapeWriteDeadline(c)
	var req applyRescrapeFieldRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		respondLocalizedError(c, http.StatusBadRequest, "请求参数无效", "Invalid payload")
		return
	}
	key := strings.TrimSpace(req.Key)
	if key == "" {
		respondLocalizedError(c, http.StatusBadRequest, "缺少字段名", "Missing field key")
		return
	}
	provider := scrape.ProviderManualScrape
	if parsed, ok := scrape.ProviderForSource(req.Source); ok {
		provider = parsed
	}
	// The cover lives on disk, not in the row, so it is written here instead of
	// through ApplyJavField.
	if key == "cover" {
		if !applyRescrapeCover(c, item, req.Value) {
			return
		}
		stored, err := dbpkg.Default().GetJav(c.Request.Context(), item.ID, nil)
		if err != nil {
			stored = item
		}
		c.Header("Cache-Control", "no-store")
		c.JSON(http.StatusOK, gin.H{"item": stored})
		return
	}
	if key == "sample_images" {
		if !applyRescrapeSampleImages(c, item, req.Value) {
			return
		}
		stored, err := dbpkg.Default().GetJav(c.Request.Context(), item.ID, nil)
		if err != nil {
			stored = item
		}
		c.Header("Cache-Control", "no-store")
		c.JSON(http.StatusOK, gin.H{"item": stored})
		return
	}
	updated, err := dbpkg.Default().ApplyJavField(c.Request.Context(), item.ID, key, req.Value, provider)
	if err != nil {
		logging.Error("rescrape apply field id=%d key=%s: %v", item.ID, key, err)
		if errors.Is(err, dbpkg.ErrJavFieldLocked) {
			respondLocalizedError(c, http.StatusConflict,
				"该字段已锁定，先解锁再保存", "This field is locked; unlock it first")
			return
		}
		respondLocalizedError(c, http.StatusBadRequest, "该项不能单独写入", "This field cannot be written on its own")
		return
	}
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, gin.H{"item": updated})
}

// extendRescrapeWriteDeadline lifts the server's 30s write timeout: a scrape
// walk can run for minutes, and the stream writes far longer than that.
func extendRescrapeWriteDeadline(c *gin.Context) {
	if err := http.NewResponseController(c.Writer).SetWriteDeadline(time.Time{}); err != nil && !errors.Is(err, http.ErrNotSupported) {
		logging.Error("extend rescrape write deadline: %v", err)
	}
}
func contextWithRescrapeTimeout(c *gin.Context) context.Context {
	ctx, cancel := context.WithTimeout(c.Request.Context(), rescrapeTimeout)
	go func() {
		<-ctx.Done()
		cancel()
	}()
	return ctx
}

func loadJavForRescrape(c *gin.Context) (*models.Jav, bool) {
	id, err := strconv.ParseInt(strings.TrimSpace(c.Param("id")), 10, 64)
	if err != nil || id <= 0 {
		respondLocalizedError(c, http.StatusBadRequest, "JAV 作品 ID 无效", "Invalid JAV item ID")
		return nil, false
	}
	item, err := dbpkg.Default().GetJav(c.Request.Context(), id, nil)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			respondLocalizedError(c, http.StatusNotFound, "JAV 作品不存在", "JAV item was not found")
			return nil, false
		}
		logging.Error("load JAV for rescrape id=%d: %v", id, err)
		respondLocalizedError(c, http.StatusInternalServerError, "加载 JAV 详情失败", "Failed to load JAV details")
		return nil, false
	}
	if strings.TrimSpace(item.Code) == "" {
		respondLocalizedError(c, http.StatusBadRequest, "该作品没有番号，无法刮削", "This item has no code to scrape")
		return nil, false
	}
	return item, true
}

func buildRescrapeResponse(ctx context.Context, item *models.Jav, info *scrape.JavInfo, trace *scrape.ScrapeTrace) *rescrapeResponse {
	code := item.Code
	resp := &rescrapeResponse{Code: code, Info: info, CoverExists: cover.Exists(code)}
	sources := map[string]string{}
	if trace != nil {
		resp.Logs = trace.Logs
		for _, field := range trace.Fields {
			sources[field.Key] = field.Source
		}
	}
	resp.StoredTags = storedScrapedTagNames(ctx, item.ID)
	femaleActors, maleActors := splitScrapedCast(ctx, info)
	if len(maleActors) == 0 {
		// JavDB 常常不标男优；用 macho-av 的出演名单减去已知女优补上。
		if names := machoAVMaleActors(ctx, code, femaleActors); len(names) > 0 {
			maleActors = names
			sources["male_actors"] = "machoav"
		}
		// macho-av 没有结果时，用 av-checker.com 明确标注的男优名单补全。
		if len(maleActors) == 0 {
			if names := avcheckerMaleActors(ctx, code, femaleActors); len(names) > 0 {
				maleActors = names
				sources["male_actors"] = "avchecker"
			}
		}
	}
	if info != nil && prefersAvWikiCast(code) {
		names := avWikiCastNames(ctx, code)
		source := "avwiki"
		if len(names) == 0 {
			names = javdbCastNames(ctx, code)
			source = "javdb"
		}
		if len(names) > 0 {
			femaleActors = names
			sources["actors"] = source
		}
	}
	// MGS 素人 works: the site's cast is stage names, JavDB has the real ones.
	if info != nil && prefersJavDBCast(code) {
		if names := javdbCastNames(ctx, code); len(names) > 0 {
			femaleActors = names
			sources["actors"] = "javdb"
			logging.Info("rescrape cast from javdb code=%s actors=%v", code, names)
		} else {
			logging.Info("rescrape javdb cast empty code=%s keep=%v", code, femaleActors)
		}
	}
	if len(femaleActors) == 0 && info != nil {
		// Some codes only have their cast listed on av-wiki; use it so the page
		// can still show and save the actresses.
		if refs, refErr := scrape.LookupActressRefsByCode(ctx, code); refErr == nil && len(refs) > 0 {
			names := make([]string, 0, len(refs))
			for _, ref := range refs {
				if name := strings.TrimSpace(ref.Name); name != "" {
					names = append(names, name)
				}
			}
			if len(names) > 0 {
				femaleActors = names
				sources["actors"] = "avwiki"
			}
		}
	}
	for _, key := range rescrapeFieldOrder {
		var value any
		switch key {
		case "actors":
			value = femaleActors
		case "tags":
			// Show what saving would store, not the raw source spellings.
			if names, ok := rescrapeValue(key, info).([]string); ok && len(names) > 0 {
				value = dbpkg.CanonicalJavTagNames(names)
				break
			}
			value = rescrapeValue(key, info)
		case "studio":
			// Resolve through the studio aliases so プレステージ shows as Prestige,
			// the name the row already holds.
			if raw, ok := rescrapeValue(key, info).(string); ok && strings.TrimSpace(raw) != "" {
				source := sources[key]
				if resolved := dbpkg.Default().ResolveJavStudioName(ctx, raw); strings.TrimSpace(resolved) != "" {
					value = resolved
					break
				}
				_ = source
			}
			value = rescrapeValue(key, info)
		case "male_actors":
			value = maleActors
		default:
			value = rescrapeValue(key, info)
		}
		resp.Fields = append(resp.Fields, rescrapeField{
			Key:       key,
			Source:    sources[key],
			Value:     value,
			HasData:   rescrapeHasData(key, value),
			SourceURL: rescrapeSourceURL(sources[key], code),
		})
	}
	if info != nil {
		diffCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
		defer cancel()
		if url := strings.TrimSpace(info.CoverURL); url != "" {
			exists, same, _, _ := coverMatchesLocal(diffCtx, code, url)
			resp.CoverExists = resp.CoverExists || exists
			resp.CoverSame = exists && same
		}
		if len(item.SampleImages) > 0 && len(info.SampleImages) > 0 {
			resp.SamplesSame = samplesMatchStored(diffCtx, item.SampleImages, info.SampleImages)
		}
	}
	return resp
}

// machoAVMaleActors reads macho-av's 出演 list and keeps the names that are not
// known actresses. At least one recognised actress is required so an unknown
// cast is not written as an all-male one.
func machoAVMaleActors(ctx context.Context, code string, femaleActors []string) []string {
	lookupCtx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()
	client := machoav.New(nil)
	info, err := client.LookupJavByCode(lookupCtx, code)
	if err != nil || info == nil || len(info.Actors) == 0 {
		return nil
	}
	names := scrape.FilterActorNames(info.Actors)
	if len(names) == 0 {
		return nil
	}
	known, err := dbpkg.Default().KnownFemaleIdolNames(ctx, names)
	if err != nil {
		return nil
	}
	for _, name := range femaleActors {
		if strings.TrimSpace(name) != "" {
			known[name] = true
		}
	}
	male := make([]string, 0, len(names))
	for _, name := range names {
		if !known[name] {
			male = append(male, name)
		}
	}
	return male
}

// avcheckerMaleActors reads the explicitly labelled male cast from av-checker.com.
func avcheckerMaleActors(ctx context.Context, code string, femaleActors []string) []string {
	lookupCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	info, err := avchecker.New(nil).LookupJavByCode(lookupCtx, code)
	if err != nil || info == nil || len(info.MaleActors) == 0 {
		return nil
	}
	names := scrape.FilterActorNames(info.MaleActors)
	if len(names) == 0 {
		return nil
	}
	known, err := dbpkg.Default().KnownFemaleIdolNames(ctx, names)
	if err != nil {
		return nil
	}
	for _, name := range femaleActors {
		if strings.TrimSpace(name) != "" {
			known[name] = true
		}
	}
	male := make([]string, 0, len(names))
	for _, name := range names {
		if !known[name] {
			male = append(male, name)
		}
	}
	return male
}

// splitScrapedCast separates a mixed credit list. Sources rarely expose gender,
// so names already stored as male actors are moved out of the actress list.
func splitScrapedCast(ctx context.Context, info *scrape.JavInfo) (female, male []string) {
	if info == nil {
		return nil, nil
	}
	// Page controls such as "▼すべて表示する" get parsed as cast on some sites.
	info.Actors = scrape.FilterActorNames(info.Actors)
	info.MaleActors = scrape.FilterActorNames(info.MaleActors)
	maleMarked := make(map[string]bool, len(info.MaleActors))
	for _, name := range info.MaleActors {
		maleMarked[name] = true
		male = append(male, name)
	}
	names := make([]string, 0, len(info.Actors))
	for _, name := range info.Actors {
		names = append(names, name)
	}
	genders := dbpkg.Default().ActorGendersByNames(ctx, names)
	for _, name := range info.Actors {
		if maleMarked[name] {
			continue
		}
		if genders[name] == "male" {
			male = append(male, name)
			continue
		}
		female = append(female, name)
	}
	return female, male
}

func rescrapeHasData(key string, value any) bool {
	switch typed := value.(type) {
	case nil:
		return false
	case string:
		return strings.TrimSpace(typed) != ""
	case []string:
		return len(typed) > 0
	case int:
		return typed > 0 || key == "duration_min"
	case int64:
		return typed > 0
	case bool:
		return true
	default:
		return true
	}
}

func rescrapeValue(key string, info *scrape.JavInfo) any {
	if info == nil {
		return nil
	}
	switch key {
	case "title":
		return info.Title
	case "zh_title":
		return info.ZhTitle
	case "description":
		return info.Description
	case "studio":
		return info.Studio
	case "series":
		return info.Series
	case "release_unix":
		return info.ReleaseUnix
	case "duration_min":
		return info.DurationMin
	case "is_uncensored":
		if info.IsUncensored == nil {
			return nil
		}
		return *info.IsUncensored
	case "actors":
		return info.Actors
	case "male_actors":
		return info.MaleActors
	case "tags":
		return info.Tags
	case "cover":
		return info.CoverURL
	case "sample_images":
		// The page renders the thumbnails and saves the same list back.
		return info.SampleImages
	default:
		return nil
	}
}

// rescrapeJavStream walks the sources and pushes one NDJSON line per step, so
// the page can render the log while the scrape is still running.
func rescrapeJavStream(c *gin.Context) {
	item, ok := loadJavForRescrape(c)
	if !ok {
		return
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

	ctx := contextWithRescrapeTimeout(c)
	onlyIDs := rescrapeSourceFilter(strings.TrimSpace(c.Query("source")))
	need := strings.ToLower(strings.TrimSpace(c.Query("need")))
	needMaleActors := strings.Contains(need, "male_actors")
	needDescription := strings.Contains(need, "description")
	// A full rescrape (no explicit field list) also asks for the male cast:
	// most sources only expose it on some pages, so stopping at the first
	// complete result used to leave title after title without male actors.
	if need == "" {
		needMaleActors = true
	}
	emit := func(event scrape.ScrapeEvent) { write(event) }
	var info *scrape.JavInfo
	var trace *scrape.ScrapeTrace
	var err error
	if len(onlyIDs) == 0 && (needMaleActors || needDescription) {
		info, trace, err = scrape.ResolveJavStreamNeeds(ctx, item.Code, needDescription, needMaleActors, emit)
	} else {
		info, trace, err = scrape.ResolveJavWithTraceStreamFiltered(ctx, item.Code, onlyIDs, emit)
	}
	if err != nil && info == nil {
		write(gin.H{
			"type":      "error",
			"message":   err.Error(),
			"not_found": errors.Is(err, scrape.ErrNotFound),
		})
		return
	}
	if info != nil && needMaleActors && len(info.MaleActors) == 0 {
		// The mixed walk often reaches the JavDB search page but not the detail
		// page that lists the male cast, so ask JavDB for this code alone. A
		// short pause keeps the two JavDB hits from landing back to back.
		write(gin.H{"type": "progress", "status": "lookup", "message": "查询男优（JavDB）"})
		time.Sleep(2 * time.Second)
		// Detached from the walk's deadline: the walk may already have used most
		// of it, and JavDB needs a fresh detail fetch to list the male cast.
		maleCtx, maleCancel := context.WithTimeout(context.Background(), 90*time.Second)
		if maleInfo, _, maleErr := scrape.ResolveJavWithTraceStreamFiltered(maleCtx, item.Code, []string{"javdb"}, func(scrape.ScrapeEvent) {}); maleErr == nil && maleInfo != nil && len(maleInfo.MaleActors) > 0 {
			info.MaleActors = maleInfo.MaleActors
		}
		maleCancel()
		// JavDB only marks gender on some pages, so the cast also gets split by
		// what the library already knows: a name stored as a male performer is
		// moved out of the actress list.
		if names := maleNamesFromLibrary(c.Request.Context(), info.Actors); len(names) > 0 {
			info.MaleActors = mergeNames(info.MaleActors, names)
			info.Actors = dropNames(info.Actors, names)
			logging.Info("male split by library code=%s male=%v actors=%v", item.Code, info.MaleActors, info.Actors)
		}
	}
	if info != nil && needMaleActors && len(info.MaleActors) == 0 {
		// Only the default walk falls back to the wiki: an explicit source pick
		// (the male row asks for javdb) must answer fast instead of waiting on a
		// flaky third-party render.
		if len(onlyIDs) == 0 {
			write(gin.H{"type": "progress", "status": "lookup", "message": "查询男优（AV男優まとめ）"})
			wikiCtx, wikiCancel := context.WithTimeout(context.Background(), 45*time.Second)
			if names := enrichment.MaleActorsByCode(wikiCtx, item.Code); len(names) > 0 {
				info.MaleActors = names
			}
			wikiCancel()
		}
	}
	resp := buildRescrapeResponse(c.Request.Context(), item, info, trace)
	write(gin.H{"type": "done", "payload": resp})
	saveRescrapeSnapshot(item, resp)
}

// storedScrapedTagNames lists the tags the work already has from scrape
// providers (manual tags are excluded) so a comparison is apples to apples.
func storedScrapedTagNames(ctx context.Context, javID int64) []string {
	if javID <= 0 {
		return nil
	}
	names, err := dbpkg.Default().ScrapedJavTagNames(ctx, javID)
	if err != nil {
		return nil
	}
	return names
}

// maleNamesFromLibrary reports which of the given cast names are stored as male
// performers, so a page that fails to mark gender still yields a male list.
func maleNamesFromLibrary(ctx context.Context, names []string) []string {
	if len(names) == 0 {
		return nil
	}
	genders, err := dbpkg.Default().JavIdolGendersByName(ctx, names)
	if err != nil || len(genders) == 0 {
		return nil
	}
	male := make([]string, 0, len(genders))
	for name, gender := range genders {
		if strings.EqualFold(strings.TrimSpace(gender), "male") {
			male = append(male, name)
		}
	}
	return male
}

func mergeNames(existing, extra []string) []string {
	out := append([]string(nil), existing...)
	seen := make(map[string]bool, len(out))
	for _, name := range out {
		seen[name] = true
	}
	for _, name := range extra {
		if !seen[name] {
			seen[name] = true
			out = append(out, name)
		}
	}
	return out
}

func dropNames(names, remove []string) []string {
	if len(remove) == 0 {
		return names
	}
	gone := make(map[string]bool, len(remove))
	for _, name := range remove {
		gone[name] = true
	}
	out := make([]string, 0, len(names))
	for _, name := range names {
		if !gone[name] {
			out = append(out, name)
		}
	}
	return out
}

// saveRescrapeSnapshot stores the finished run so the page can show earlier
// ones. It runs after the response is written, so it uses its own context.
func saveRescrapeSnapshot(item *models.Jav, resp *rescrapeResponse) {
	data, err := json.Marshal(resp)
	if err != nil {
		logging.Error("marshal rescrape snapshot jav=%d: %v", item.ID, err)
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if _, err := dbpkg.Default().SaveJavScrapeSnapshot(ctx, item.ID, item.Code, string(data)); err != nil {
		logging.Error("save rescrape snapshot jav=%d: %v", item.ID, err)
	}
}

// listRescrapeSnapshots returns the stored runs for one title.
func listRescrapeSnapshots(c *gin.Context) {
	item, ok := loadJavForRescrape(c)
	if !ok {
		return
	}
	items, err := dbpkg.Default().ListJavScrapeSnapshots(c.Request.Context(), item.ID)
	if err != nil {
		logging.Error("list rescrape snapshots jav=%d: %v", item.ID, err)

		respondLocalizedError(c, http.StatusInternalServerError, "读取刮削记录失败", "Failed to load scrape history")
		return
	}
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, gin.H{"items": items})
}

// getRescrapeSnapshot returns one stored run with the payload the UI rendered.
func getRescrapeSnapshot(c *gin.Context) {
	id, err := strconv.ParseInt(strings.TrimSpace(c.Param("snapshotId")), 10, 64)
	if err != nil || id <= 0 {

		respondLocalizedError(c, http.StatusBadRequest, "记录 ID 无效", "Invalid snapshot ID")
		return
	}
	rec, err := dbpkg.Default().GetJavScrapeSnapshot(c.Request.Context(), id)
	if err != nil {

		respondLocalizedError(c, http.StatusNotFound, "刮削记录不存在", "Snapshot was not found")
		return
	}
	// The stored run keeps the comparison it made at scrape time, so a cover
	// saved afterwards would still read "changed". Recompute it on read: the
	// file on disk is the current truth.
	payload := []byte(rec.Payload)
	var doc map[string]any
	if err := json.Unmarshal(payload, &doc); err == nil {
		code, _ := doc["code"].(string)
		coverURL := ""
		if fields, ok := doc["fields"].([]any); ok {
			for _, entry := range fields {
				field, _ := entry.(map[string]any)
				if field["key"] != "cover" {
					continue
				}
				coverURL, _ = field["value"].(string)
			}
		}
		// Old snapshots carry the raw studio spelling; resolve it so a stored run
		// does not read "changed" for プレステージ next to Prestige.
		if fields, ok := doc["fields"].([]any); ok {
			for _, entry := range fields {
				field, _ := entry.(map[string]any)
				if field["key"] != "studio" {
					continue
				}
				raw, _ := field["value"].(string)
				if strings.TrimSpace(raw) != "" {
					if resolved := dbpkg.Default().ResolveJavStudioName(c.Request.Context(), raw); strings.TrimSpace(resolved) != "" {
						field["value"] = resolved
					}
				}
			}
			if out, marshalErr := json.Marshal(doc); marshalErr == nil {
				payload = out
			}
		}
		if strings.TrimSpace(code) != "" && strings.TrimSpace(coverURL) != "" {
			cmpCtx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
			exists, same, _, _ := coverMatchesLocal(cmpCtx, code, coverURL)
			cancel()
			doc["cover_same"] = same
			if exists {
				doc["cover_exists"] = true
			}
			if out, marshalErr := json.Marshal(doc); marshalErr == nil {
				payload = out
			}
		}
	}
	c.Header("Cache-Control", "no-store")
	c.Data(http.StatusOK, "application/json; charset=utf-8", payload)
}

// applyRescrapeSnapshot writes one stored run back to the library. Images are
// left alone: the snapshot only ever held metadata.
func applyRescrapeSnapshot(c *gin.Context) {
	item, ok := loadJavForRescrape(c)
	if !ok {
		return
	}
	extendRescrapeWriteDeadline(c)
	id, err := strconv.ParseInt(strings.TrimSpace(c.Param("snapshotId")), 10, 64)
	if err != nil || id <= 0 {
		respondLocalizedError(c, http.StatusBadRequest, "记录 ID 无效", "Invalid snapshot ID")
		return
	}
	rec, err := dbpkg.Default().GetJavScrapeSnapshot(c.Request.Context(), id)
	if err != nil {
		respondLocalizedError(c, http.StatusNotFound, "刮削记录不存在", "Snapshot was not found")
		return
	}
	if rec.JavID != item.ID {
		respondLocalizedError(c, http.StatusBadRequest, "记录不属于该作品", "Snapshot belongs to another title")
		return
	}
	var payload rescrapeResponse
	if err := json.Unmarshal([]byte(rec.Payload), &payload); err != nil || payload.Info == nil {
		respondLocalizedError(c, http.StatusBadRequest, "刮削记录已损坏", "Snapshot is unreadable")
		return
	}
	if strings.TrimSpace(payload.Info.Code) == "" {
		payload.Info.Code = item.Code
	}
	updated, err := dbpkg.Default().SaveJavInfoOverwrite(c.Request.Context(), payload.Info)
	if err != nil {
		logging.Error("apply rescrape snapshot id=%d: %v", id, err)
		respondLocalizedError(c, http.StatusInternalServerError, "写入刮削记录失败", "Failed to apply the snapshot")
		return
	}
	stored, err := dbpkg.Default().GetJav(c.Request.Context(), updated.ID, nil)
	if err != nil {
		stored = updated
	}
	downloadManualJavCover(c.Request.Context(), payload.Info)
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, gin.H{"item": stored})
}

// rescrapeSourceURL links a field's source back to its public page.
func rescrapeSourceURL(source, code string) string {
	if source == "" || code == "" {
		return ""
	}
	// av-wiki is a cast index rather than a movie source, so it is not in the
	// provider registry; its work page is simply /<code>/.
	if strings.EqualFold(strings.TrimSpace(source), "avwiki") {
		return "https://av-wiki.net/" + strings.ToLower(strings.TrimSpace(code)) + "/"
	}
	provider, ok := scrape.ProviderForSource(source)
	if !ok {
		return ""
	}
	return scrape.SamplePageURL(provider, code)
}

// recoverPrefixedCode rewrites a stored code that lost its numeric prefix.
// Codes like 259LUXU-1906 used to be parsed as LUXU-1906, and mgstage only
// answers the full spelling, so the stored value is repaired from the file name
// before the walk starts.
func recoverPrefixedCode(ctx context.Context, item *models.Jav) *models.Jav {
	if item == nil || strings.TrimSpace(item.Code) == "" {
		return item
	}
	current := strings.TrimSpace(item.Code)
	for _, video := range item.Videos {
		path := strings.TrimSpace(video.Path)
		if path == "" {
			continue
		}
		for _, candidate := range util.ExtractCodeFromName(path) {
			if len(candidate) <= len(current) {
				continue
			}
			if !strings.HasSuffix(strings.ToUpper(candidate), strings.ToUpper(current)) {
				continue
			}
			if err := dbpkg.Default().UpdateJavCode(ctx, item.ID, candidate); err != nil {
				logging.Error("repair jav code id=%d %s -> %s: %v", item.ID, current, candidate, err)
				return item
			}
			logging.Info("repaired jav code id=%d %s -> %s", item.ID, current, candidate)
			item.Code = candidate
			return item
		}
	}
	return item
}

// applyRescrapeCover downloads the scraped cover over the existing file. Covers
// are plain files (not columns), so the per-row save button needs its own path.
func applyRescrapeCover(c *gin.Context, item *models.Jav, value any) bool {
	url := strings.TrimSpace(fmt.Sprint(value))
	if url == "" || url == "<nil>" {
		respondLocalizedError(c, http.StatusBadRequest, "封面地址为空", "The cover URL is empty")
		return false
	}
	cfg := common.CurrentConfig()
	if cfg == nil || strings.TrimSpace(cfg.JavCoverDir) == "" {
		respondLocalizedError(c, http.StatusInternalServerError, "封面目录未配置", "The cover directory is not configured")
		return false
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 45*time.Second)
	defer cancel()
	if err := cover.DownloadFromURL(ctx, cfg.JavCoverDir, item.Code, url); err != nil {
		logging.Error("apply rescrape cover id=%d code=%s: %v", item.ID, item.Code, err)
		respondLocalizedError(c, http.StatusBadGateway, "下载封面失败，请检查图片地址", "Failed to download the cover; check the image URL")
		return false
	}
	return true
}

// applyRescrapeSampleImages writes the sample image list. The row shows a count,
// so a scalar value falls back to the newest stored scrape run for that title.
func applyRescrapeSampleImages(c *gin.Context, item *models.Jav, value any) bool {
	switch value.(type) {
	case []any, []map[string]any:
		if _, err := dbpkg.Default().ApplyJavField(c.Request.Context(), item.ID, "sample_images", value, scrape.ProviderManualScrape); err != nil {
			logging.Error("apply rescrape sample images id=%d: %v", item.ID, err)
			respondLocalizedError(c, http.StatusBadRequest, "剧照数据无效", "The sample image list is invalid")
			return false
		}
		return true
	}
	ctx := c.Request.Context()
	snapshots, err := dbpkg.Default().ListJavScrapeSnapshots(ctx, item.ID)
	if err != nil {
		logging.Error("list snapshots for sample images id=%d: %v", item.ID, err)
	}
	for _, snapshot := range snapshots {
		rec, err := dbpkg.Default().GetJavScrapeSnapshot(ctx, snapshot.ID)
		if err != nil {
			continue
		}
		var payload rescrapeResponse
		if json.Unmarshal([]byte(rec.Payload), &payload) != nil || payload.Info == nil || len(payload.Info.SampleImages) == 0 {
			continue
		}
		samples := make([]map[string]any, 0, len(payload.Info.SampleImages))
		for _, sample := range payload.Info.SampleImages {
			samples = append(samples, map[string]any{
				"thumbnail_url": sample.ThumbnailURL,
				"detail_url":    sample.DetailURL,
			})
		}
		if _, err := dbpkg.Default().ApplyJavField(ctx, item.ID, "sample_images", samples, scrape.ProviderManualScrape); err != nil {
			logging.Error("apply rescrape sample images id=%d: %v", item.ID, err)
			respondLocalizedError(c, http.StatusBadRequest, "写入剧照失败", "Failed to save the sample images")
			return false
		}
		return true
	}
	respondLocalizedError(c, http.StatusBadRequest, "没有可写入的剧照，请先重新刮削", "No sample images to save; rescrape first")
	return false
}

// rescrapeSourceFilter maps the dialog option to provider ids. "javdb" also
// covers the JavDB API provider, since both carry the same catalogue.
func rescrapeSourceFilter(source string) []string {
	switch strings.ToLower(strings.TrimSpace(source)) {
	case "javdb":
		return []string{"javdb", "javdb-api"}
	}
	return nil
}
