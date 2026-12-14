package api

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"javboss/internal/common/logging"
	dbpkg "javboss/internal/db"
	"javboss/internal/jav/scrape"
	"javboss/internal/util"
)

// actressProfilePayload is the wire shape of one scraped actress profile.
type actressProfilePayload struct {
	JapaneseName string   `json:"japanese_name"`
	RomanName    string   `json:"roman_name"`
	ChineseName  string   `json:"chinese_name"`
	HeightCM     int      `json:"height_cm"`
	Bust         int      `json:"bust"`
	Waist        int      `json:"waist"`
	Hips         int      `json:"hips"`
	Cup          int      `json:"cup"`
	BirthDate    string   `json:"birth_date"`
	DebutYear    int      `json:"debut_year"`
	RetireYear   int      `json:"retire_year"`
	ProfileURL   string   `json:"profile_url"`
	Aliases      []string `json:"aliases"`
}

func newActressProfilePayload(info *scrape.ActressInfo) actressProfilePayload {
	payload := actressProfilePayload{}
	if info == nil {
		return payload
	}
	payload.DebutYear = info.DebutYear
	payload.RetireYear = info.RetireYear
	payload.JapaneseName = info.JapaneseName
	payload.RomanName = info.RomanName
	payload.ChineseName = info.ChineseName
	payload.HeightCM = info.HeightCM
	payload.Bust = info.Bust
	payload.Waist = info.Waist
	payload.Hips = info.Hips
	payload.Cup = info.Cup
	payload.ProfileURL = info.ProfileURL
	if len(info.Aliases) > 0 {
		// 预览里也不要把标题串当别名展示，和入库用的是同一套判断。
		kept := make([]string, 0, len(info.Aliases))
		for _, alias := range info.Aliases {
			if util.LooksLikeActorAlias(alias) {
				kept = append(kept, alias)
			}
		}
		if len(kept) > 0 {
			payload.Aliases = kept
		}
	}
	if info.BirthDate > 0 {
		payload.BirthDate = time.Unix(int64(info.BirthDate), 0).UTC().Format("2006-01-02")
	}
	return payload
}

// resolveJavActressProfile reads a profile by name. MinnanoAV is the primary
// source because it also reports former names; AV Wiki and JavModel are the
// fallbacks used when Minnanon returns nothing.
func resolveJavActressProfile(ctx context.Context, name, source string) (*scrape.ActressInfo, string, error) {
	candidates := []struct {
		provider scrape.Provider
		label    string
	}{
		{scrape.ProviderMinnanoAV, "minnano"},
		{scrape.ProviderAVWiki, "avwiki"},
		{scrape.ProviderAVBase, "avbase"},
		{scrape.ProviderJavModel, "javmodel"},
	}
	sources := candidates
	explicit := false
	if wanted := strings.ToLower(strings.TrimSpace(source)); wanted != "" {
		explicit = true
		sources = nil
		for _, candidate := range candidates {
			if candidate.label == wanted {
				sources = append(sources, candidate)
				break
			}
		}
		if len(sources) == 0 {
			return nil, "", fmt.Errorf("unknown actress source: %s", source)
		}
		// A blocked or broken source must not fail the whole lookup: keep the
		// remaining ones behind it, so an explicit avbase that Cloudflare now
		// rejects still falls through to AV Wiki.
		for _, candidate := range candidates {
			if candidate.label != sources[0].label {
				sources = append(sources, candidate)
			}
		}
	}
	var lastErr error
	for _, source := range sources {
		if ctx.Err() != nil {
			return nil, "", ctx.Err()
		}
		info, err := scrape.LookupActressByJapaneseName(ctx, name, source.provider)
		if err != nil {
			if !errors.Is(err, scrape.ErrNotFound) {
				logging.Info("actress profile lookup failed source=%s name=%s err=%v", source.label, name, err)
				lastErr = err
			}
			continue
		}
		if info == nil {
			continue
		}
		return info, source.label, nil
	}
	// An explicitly requested source that failed for a transport reason (site
	// protection, timeout) is not the same as "no such actress"; surface it so the
	// UI can suggest another source instead of claiming the name does not exist.
	if explicit && lastErr != nil {
		return nil, "", lastErr
	}
	return nil, "", scrape.ErrNotFound
}

// lookupJavActressesByCode lists the actresses credited on a work, so a card
// without actress links can still be filled in.
func lookupJavActressesByCode(c *gin.Context) {
	code := strings.ToUpper(strings.TrimSpace(c.Query("code")))
	if code == "" {
		respondLocalizedError(c, http.StatusBadRequest, "番号不能为空", "Code is required")
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 45*time.Second)
	defer cancel()
	refs, err := scrape.LookupActressRefsByCode(ctx, code)
	if err != nil {
		if errors.Is(err, scrape.ErrNotFound) {
			respondLocalizedError(c, http.StatusNotFound, "该番号没有查到女优信息", "No actress was found for this code")
			return
		}
		logging.Error("lookup actresses code=%s: %v", code, err)
		respondLocalizedError(c, http.StatusBadGateway, "查询女优失败，请稍后重试", "Failed to look up actresses; try again later")
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"code":      code,
		"source":    "avwiki",
		"actresses": refs,
	})
}

// getJavActressProfile returns a scraped profile for one actress name. It powers
// the preview before the user commits a fill.
func getJavActressProfile(c *gin.Context) {
	name := strings.TrimSpace(c.Query("name"))
	if name == "" {
		respondLocalizedError(c, http.StatusBadRequest, "女优名不能为空", "Actress name is required")
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 45*time.Second)
	defer cancel()
	info, source, err := resolveJavActressProfile(ctx, name, c.Query("source"))
	if err != nil {
		if errors.Is(err, scrape.ErrNotFound) {
			respondLocalizedError(c, http.StatusNotFound, "没有查到该女优的资料", "No profile was found for this actress")
			return
		}
		logging.Error("actress profile name=%s: %v", name, err)
		if strings.TrimSpace(c.Query("source")) != "" {
			respondLocalizedError(c, http.StatusBadGateway, "这个数据源现在访问不了（被网站验证拦住），其它数据源也没查到，请稍后重试", "This source is blocked right now and no other source matched; try again later")
			return
		}
		respondLocalizedError(c, http.StatusBadGateway, "查询女优资料失败，请稍后重试", "Failed to load the actress profile; try again later")
		return
	}
	if info.ChineseName != "" {
		info.ChineseName = util.SimplifyChineseName(info.ChineseName)
	}
	c.JSON(http.StatusOK, gin.H{
		"name":    name,
		"source":  source,
		"profile": newActressProfilePayload(info),
	})
}

// fillJavActressProfile writes a scraped profile onto an existing idol or creates
// the idol, and optionally links it to the work being viewed. The caller normally
// sends the profile it previewed so the saved values match what was on screen; a
// bare name falls back to a fresh lookup.
func fillJavActressProfile(c *gin.Context) {
	var req struct {
		JavID     int64  `json:"jav_id"`
		IdolID    int64  `json:"idol_id"`
		Name      string `json:"name"`
		Overwrite bool   `json:"overwrite"`
		// Source pins the provider (e.g. "minnano"), which is what carries the
		// AV出演期間 years a general profile lookup may skip.
		Source  string                 `json:"source"`
		Profile *actressProfilePayload `json:"profile"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondLocalizedError(c, http.StatusBadRequest, "回填请求无效", "Invalid fill request")
		return
	}
	name := strings.TrimSpace(req.Name)

	ctx, cancel := context.WithTimeout(c.Request.Context(), 120*time.Second)
	defer cancel()

	profile := dbpkg.JavIdolProfileInput{}
	source := "preview"
	// originalName is the spelling the source used. An idol row now keeps a
	// single name, so a different original spelling is carried as an alias
	// instead of being dropped.
	originalName := ""
	if req.Profile != nil && strings.TrimSpace(req.Profile.JapaneseName) != "" {
		profile = javIdolProfileFromPayload(*req.Profile)
		originalName = strings.TrimSpace(req.Profile.JapaneseName)
		if name == "" {
			name = profile.Name
		}
	} else {
		if name == "" {
			respondLocalizedError(c, http.StatusBadRequest, "女优名不能为空", "Actress name is required")
			return
		}
		info, resolvedSource, err := resolveJavActressProfile(ctx, name, req.Source)
		if err != nil {
			if errors.Is(err, scrape.ErrNotFound) {
				respondLocalizedError(c, http.StatusNotFound, "没有查到该女优的资料", "No profile was found for this actress")
				return
			}
			logging.Error("fill actress profile name=%s: %v", name, err)
			respondLocalizedError(c, http.StatusBadGateway, "查询女优资料失败，请稍后重试", "Failed to load the actress profile; try again later")
			return
		}
		if info.ChineseName != "" {
			info.ChineseName = util.SimplifyChineseName(info.ChineseName)
		}
		source = resolvedSource
		originalName = strings.TrimSpace(info.JapaneseName)
		profile = javIdolProfileFromInfo(name, info)
	}
	if name == "" {
		respondLocalizedError(c, http.StatusBadRequest, "女优名不能为空", "Actress name is required")
		return
	}
	profile.Name = name
	if originalName != "" && originalName != name {
		profile.Aliases = append(profile.Aliases, originalName)
	}

	idol, filled, err := dbpkg.Default().FillJavIdolFromProfile(ctx, dbpkg.JavIdolFillInput{
		IdolID:    req.IdolID,
		JavID:     req.JavID,
		Overwrite: req.Overwrite,
		Profile:   profile,
	})
	if err != nil {
		logging.Error("fill actress profile name=%s idol=%d jav=%d: %v", name, req.IdolID, req.JavID, err)
		respondLocalizedError(c, http.StatusBadRequest, "写入女优资料失败", "Failed to save the actress profile")
		return
	}
	if filled == nil {
		filled = []string{}
	}
	payload := gin.H{
		"idol":   idol,
		"source": source,
		"filled": filled,
	}
	if req.JavID > 0 {
		if jav, err := dbpkg.Default().GetJav(ctx, req.JavID, nil); err == nil && jav != nil {
			payload["jav"] = jav
		}
	}
	c.JSON(http.StatusOK, payload)
}

// javIdolProfileFromPayload converts a previewed profile into the persistence input.
func javIdolProfileFromPayload(payload actressProfilePayload) dbpkg.JavIdolProfileInput {
	input := dbpkg.JavIdolProfileInput{
		Name:        strings.TrimSpace(payload.JapaneseName),
		RomanName:   payload.RomanName,
		ChineseName: payload.ChineseName,
		HeightCM:    payload.HeightCM,
		Bust:        payload.Bust,
		Waist:       payload.Waist,
		Hips:        payload.Hips,
		Cup:         payload.Cup,
		Aliases:     payload.Aliases,
		ProfileURL:  payload.ProfileURL,
		DebutYear:   payload.DebutYear,
		RetireYear:  payload.RetireYear,
	}
	if raw := strings.TrimSpace(payload.BirthDate); raw != "" {
		if parsed, err := time.Parse("2006-01-02", raw); err == nil {
			input.BirthDate = parsed.Unix()
		}
	}
	return input
}

// javIdolProfileFromInfo converts a provider result into the persistence input.
func javIdolProfileFromInfo(name string, info *scrape.ActressInfo) dbpkg.JavIdolProfileInput {
	input := dbpkg.JavIdolProfileInput{
		Name:       name,
		Aliases:    info.Aliases,
		ProfileURL: info.ProfileURL,
	}
	input.RomanName = info.RomanName
	input.ChineseName = info.ChineseName
	input.HeightCM = info.HeightCM
	input.Bust = info.Bust
	input.Waist = info.Waist
	input.Hips = info.Hips
	input.Cup = info.Cup
	input.DebutYear = info.DebutYear
	input.RetireYear = info.RetireYear
	if info.BirthDate > 0 {
		input.BirthDate = int64(info.BirthDate)
	}
	return input
}

// updateJavActressCareer stores only the career years, so a scraper can fill
// them without re-sending (and risking) the rest of the profile.
func updateJavActressCareer(c *gin.Context) {
	var req struct {
		IdolID     int64  `json:"idol_id"`
		DebutYear  *int   `json:"debut_year"`
		RetireYear *int   `json:"retire_year"`
		BirthDate  string `json:"birth_date"`
		HeightCM   *int   `json:"height_cm"`
		Bust       *int   `json:"bust"`
		Waist      *int   `json:"waist"`
		Hips       *int   `json:"hips"`
		Cup        *int   `json:"cup"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || req.IdolID <= 0 {
		respondLocalizedError(c, http.StatusBadRequest, "请求参数无效", "Invalid payload")
		return
	}
	fields := dbpkg.JavIdolScrapedFields{
		DebutYear:  req.DebutYear,
		RetireYear: req.RetireYear,
		HeightCM:   req.HeightCM,
		Bust:       req.Bust,
		Waist:      req.Waist,
		Hips:       req.Hips,
		Cup:        req.Cup,
	}
	if raw := strings.TrimSpace(req.BirthDate); raw != "" {
		if parsed, err := time.Parse("2006-01-02", raw); err == nil {
			fields.BirthDate = &parsed
		}
	}
	if fields.DebutYear == nil && fields.RetireYear == nil && fields.BirthDate == nil &&
		fields.HeightCM == nil && fields.Bust == nil && fields.Waist == nil && fields.Hips == nil && fields.Cup == nil {
		respondLocalizedError(c, http.StatusBadRequest, "没有要写入的内容", "Nothing to store")
		return
	}
	if err := dbpkg.Default().UpdateJavIdolScrapedFields(c.Request.Context(), req.IdolID, fields); err != nil {
		logging.Error("update idol career id=%d: %v", req.IdolID, err)
		respondLocalizedError(c, http.StatusInternalServerError, "写入生涯年份失败", "Failed to store career years")
		return
	}
	item, err := dbpkg.Default().GetJavIdolSummary(c.Request.Context(), req.IdolID, nil)
	if err != nil {
		respondLocalizedError(c, http.StatusInternalServerError, "读取女优失败", "Failed to load the idol")
		return
	}
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, gin.H{"idol": item})
}
