package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"slices"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"javboss/internal/common"
	"javboss/internal/common/logging"
	dbpkg "javboss/internal/db"
	"javboss/internal/jav/scrape"
	"javboss/internal/jav/scrape/cover"
	"javboss/internal/jav/scrape/javdb"
	"javboss/internal/models"
	"javboss/internal/util"
)

type javFilterQuery struct {
	IdolIDs                []int64
	TagIDs                 []int64
	Search                 string
	Prefix                 string
	StudioID               int64
	SeriesID               int64
	SoloOnly               bool
	Watched                string
	ActorCounts            []int64
	MovieType              string
	FavoriteGroupID        int64
	FavoriteRatingMin      *float64
	FavoriteRatingMax      *float64
	FavoriteRatings        []float64
	WorkAgeMin             *int
	WorkAgeMax             *int
	FavoriteOnly           bool
	FavoriteExclude        bool
	FavoriteActress        bool
	FavoriteActressExclude bool
	OrgasmMin              *int
}

func (q javFilterQuery) filters() dbpkg.JavSearchFilters {
	return dbpkg.JavSearchFilters{
		StudioID:               q.StudioID,
		SeriesID:               q.SeriesID,
		SoloOnly:               q.SoloOnly,
		Watched:                q.Watched,
		ActorCounts:            q.ActorCounts,
		MovieType:              q.MovieType,
		FavoriteGroupID:        q.FavoriteGroupID,
		FavoriteRatingMin:      q.FavoriteRatingMin,
			FavoriteRatingMax:      q.FavoriteRatingMax,
			FavoriteRatings:        q.FavoriteRatings,
		WorkAgeMin:             q.WorkAgeMin,
		WorkAgeMax:             q.WorkAgeMax,
		FavoriteOnly:           q.FavoriteOnly,
		FavoriteExclude:        q.FavoriteExclude,
		FavoriteActress:        q.FavoriteActress,
		FavoriteActressExclude: q.FavoriteActressExclude,
		OrgasmMin:              q.OrgasmMin,
	}
}

func parseJavFilterQuery(c *gin.Context) (javFilterQuery, bool) {
	query := javFilterQuery{
		IdolIDs:  parseInt64CSV(c.Query("idol_ids")),
		TagIDs:   parseInt64CSV(c.Query("tag_ids")),
		Search:   strings.TrimSpace(c.Query("search")),
		Prefix:   strings.TrimSpace(c.Query("prefix")),
		StudioID: -1,
		SoloOnly: queryBool(c, "solo", false),
	}
	switch strings.ToLower(strings.TrimSpace(c.Query("watched"))) {
	case "":
		// no watch-state filter
	case "1", "watched", "true", "seen":
		query.Watched = "watched"
	case "0", "unwatched", "false", "unseen":
		query.Watched = "unwatched"
	default:
		respondLocalizedError(c, http.StatusBadRequest, "观看状态筛选无效", "Invalid watch state filter")
		return query, false
	}
	// movie_type selects censored, uncensored, or unknown (NULL); omitted means all.
	query.MovieType = strings.TrimSpace(c.Query("movie_type"))
	switch query.MovieType {
	case "", "censored", "uncensored", "unknown":
	default:
		respondLocalizedError(c, http.StatusBadRequest, "影片类型无效", "Invalid movie type")
		return query, false
	}
	// actor_counts is a comma-separated OR filter of exact actress counts (0–5); 0 means no associated actresses.
	if raw := strings.TrimSpace(c.Query("actor_counts")); raw != "" {
		for _, part := range strings.Split(raw, ",") {
			count, err := strconv.ParseInt(strings.TrimSpace(part), 10, 64)
			if err != nil || count < 0 || count > 5 {
				respondLocalizedError(c, http.StatusBadRequest, "女优数量无效", "Invalid actress count")
				return query, false
			}
			query.ActorCounts = append(query.ActorCounts, count)
		}
	}
	if studioParam := strings.TrimSpace(c.Query("studio_id")); studioParam != "" {
		parsed, err := strconv.ParseInt(studioParam, 10, 64)
		if err != nil || parsed < 0 {
			respondLocalizedError(c, http.StatusBadRequest, "片商 ID 无效", "Invalid studio ID")
			return query, false
		}
		query.StudioID = parsed
	}
	if seriesParam := strings.TrimSpace(c.Query("series_id")); seriesParam != "" {
		parsed, err := strconv.ParseInt(seriesParam, 10, 64)
		if err != nil || parsed <= 0 {
			respondLocalizedError(c, http.StatusBadRequest, "系列 ID 无效", "Invalid series ID")
			return query, false
		}
		query.SeriesID = parsed
	}
	if raw, present := c.GetQuery("favorite_ratings"); present {
		raw = strings.TrimSpace(raw)
		if raw != "" {
			parts := strings.Split(raw, ",")
			seen := map[float64]bool{}
			for _, part := range parts {
				value, err := strconv.ParseFloat(strings.TrimSpace(part), 64)
				if err != nil || math.IsNaN(value) || math.IsInf(value, 0) || value < 0.5 || value > 5 || math.Abs(value*2-math.Round(value*2)) > 1e-9 {
					respondLocalizedError(c, http.StatusBadRequest, "喜爱度分值无效", "Invalid favorite rating")
					return query, false
				}
				if !seen[value] {
					seen[value] = true
					query.FavoriteRatings = append(query.FavoriteRatings, value)
				}
			}
			slices.Sort(query.FavoriteRatings)
		}
	}
	favoriteRatingMinParam := strings.TrimSpace(c.Query("favorite_rating_min"))
	favoriteRatingMaxParam := strings.TrimSpace(c.Query("favorite_rating_max"))
	if len(query.FavoriteRatings) == 0 && (favoriteRatingMinParam != "" || favoriteRatingMaxParam != "") {
		if favoriteRatingMinParam == "" || favoriteRatingMaxParam == "" {
			respondLocalizedError(c, http.StatusBadRequest, "喜爱度范围无效", "Invalid favorite rating range")
			return query, false
		}
		parsedMin, minErr := strconv.ParseFloat(favoriteRatingMinParam, 64)
		parsedMax, maxErr := strconv.ParseFloat(favoriteRatingMaxParam, 64)
		if minErr != nil || maxErr != nil || math.IsNaN(parsedMin) || math.IsNaN(parsedMax) || math.IsInf(parsedMin, 0) || math.IsInf(parsedMax, 0) || parsedMin < 0 || parsedMax > 5 || parsedMin > parsedMax || math.Abs(parsedMin*2-math.Round(parsedMin*2)) > 1e-9 || math.Abs(parsedMax*2-math.Round(parsedMax*2)) > 1e-9 {
			respondLocalizedError(c, http.StatusBadRequest, "喜爱度范围无效", "Invalid favorite rating range")
			return query, false
		}
		query.FavoriteRatingMin = &parsedMin
		query.FavoriteRatingMax = &parsedMax
	}
	switch strings.TrimSpace(c.Query("favorite_only")) {
	case "", "0", "false", "no":
	case "1", "true", "yes":
		query.FavoriteOnly = true
	default:
		respondLocalizedError(c, http.StatusBadRequest, "收藏筛选无效", "Invalid favorite filter")
		return query, false
	}
	switch strings.TrimSpace(c.Query("favorite_exclude")) {
	case "", "0", "false", "no":
	case "1", "true", "yes":
		query.FavoriteExclude = true
	default:
		respondLocalizedError(c, http.StatusBadRequest, "排除收藏筛选无效", "Invalid favorite exclusion filter")
		return query, false
	}
	if query.FavoriteOnly && query.FavoriteExclude {
		respondLocalizedError(c, http.StatusBadRequest, "只看收藏与排除收藏不能同时使用", "Favorites only and exclude favorites cannot be combined")
		return query, false
	}
	switch strings.TrimSpace(c.Query("favorite_actress")) {
	case "", "0", "false", "no":
	case "1", "true", "yes":
		query.FavoriteActress = true
	default:
		respondLocalizedError(c, http.StatusBadRequest, "收藏女优筛选无效", "Invalid favorite actress filter")
		return query, false
	}
	switch strings.TrimSpace(c.Query("favorite_actress_exclude")) {
	case "", "0", "false", "no":
	case "1", "true", "yes":
		query.FavoriteActressExclude = true
	default:
		respondLocalizedError(c, http.StatusBadRequest, "排除女优收藏筛选无效", "Invalid favorite actress exclusion filter")
		return query, false
	}
	if query.FavoriteActress && query.FavoriteActressExclude {
		respondLocalizedError(c, http.StatusBadRequest, "收藏女优作品与排除女优收藏不能同时使用", "Fav actress works and exclude favorite actresses cannot be combined")
		return query, false
	}
	workAgeMinParam := strings.TrimSpace(c.Query("work_age_min"))
	workAgeMaxParam := strings.TrimSpace(c.Query("work_age_max"))
	if workAgeMinParam != "" || workAgeMaxParam != "" {
		if workAgeMinParam == "" || workAgeMaxParam == "" {
			respondLocalizedError(c, http.StatusBadRequest, "拍摄年龄范围无效", "Invalid shooting age range")
			return query, false
		}
		parsedMin, minErr := strconv.Atoi(workAgeMinParam)
		parsedMax, maxErr := strconv.Atoi(workAgeMaxParam)
		if minErr != nil || maxErr != nil || parsedMin < 18 || parsedMax > 90 || parsedMin > parsedMax {
			respondLocalizedError(c, http.StatusBadRequest, "拍摄年龄范围无效", "Invalid shooting age range")
			return query, false
		}
		query.WorkAgeMin = &parsedMin
		query.WorkAgeMax = &parsedMax
	}
	if favoriteGroupParam := strings.TrimSpace(c.Query("favorite_group_id")); favoriteGroupParam != "" {
		parsed, err := strconv.ParseInt(favoriteGroupParam, 10, 64)
		if err != nil || parsed <= 0 {
			respondLocalizedError(c, http.StatusBadRequest, "收藏夹 ID 无效", "Invalid favorite group ID")
			return query, false
		}
		query.FavoriteGroupID = parsed
	}
	// orgasm_min 只在 >=1 时有意义（0 等于不过滤），负数或非数字视为无效输入。
	if raw := strings.TrimSpace(c.Query("orgasm_min")); raw != "" {
		parsed, err := strconv.Atoi(raw)
		if err != nil || parsed < 0 {
			respondLocalizedError(c, http.StatusBadRequest, "高潮次数筛选无效", "Invalid orgasm count filter")
			return query, false
		}
		if parsed >= 1 {
			query.OrgasmMin = &parsed
		}
	}
	return query, true
}

// Random facets require a seed so their sample can match the displayed list.
func parseJavRandomSeed(c *gin.Context, required bool) (*int64, bool) {
	seedParam := strings.TrimSpace(c.Query("seed"))
	if seedParam == "" && !required {
		return nil, true
	}
	parsed, err := strconv.ParseInt(seedParam, 10, 64)
	if err != nil || parsed <= 0 {
		respondLocalizedError(c, http.StatusBadRequest, "随机种子无效", "Invalid random seed")
		return nil, false
	}
	return &parsed, true
}

// searchJav accepts sort=watched (longest first) or watched_asc (shortest first)
// for cumulative watch time; legacy play_count sort values are aliases.
func searchJav(c *gin.Context) {
	limit := queryInt(c, "limit", 100)
	offset := queryInt(c, "offset", 0)
	filterQuery, ok := parseJavFilterQuery(c)
	if !ok {
		return
	}
	sort := strings.TrimSpace(c.Query("sort"))
	seed, ok := parseJavRandomSeed(c, false)
	if !ok {
		return
	}

	items, total, err := dbpkg.Default().SearchJavWithPrefixFilters(c.Request.Context(), filterQuery.IdolIDs, filterQuery.TagIDs, filterQuery.Search, filterQuery.Prefix, sort, limit, offset, seed, nil, dbpkg.JavSearchFilters{
		StudioID:               filterQuery.StudioID,
		SeriesID:               filterQuery.SeriesID,
		SoloOnly:               filterQuery.SoloOnly,
		Watched:                filterQuery.Watched,
		ActorCounts:            filterQuery.ActorCounts,
		MovieType:              filterQuery.MovieType,
		FavoriteGroupID:        filterQuery.FavoriteGroupID,
		FavoriteRatingMin:      filterQuery.FavoriteRatingMin,
		FavoriteRatingMax:      filterQuery.FavoriteRatingMax,
		FavoriteRatings:        filterQuery.FavoriteRatings,
		WorkAgeMin:             filterQuery.WorkAgeMin,
		WorkAgeMax:             filterQuery.WorkAgeMax,
		FavoriteOnly:           filterQuery.FavoriteOnly,
		FavoriteExclude:        filterQuery.FavoriteExclude,
		FavoriteActress:        filterQuery.FavoriteActress,
		FavoriteActressExclude: filterQuery.FavoriteActressExclude,
		OrgasmMin:              filterQuery.OrgasmMin,
	})
	if err != nil {
		logging.Error("SearchJav: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "搜索 JAV 作品失败", "Failed to search JAV items")
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"items": items,
		"total": total,
	})
}

func listJavFilterOptions(c *gin.Context) {
	filterQuery, ok := parseJavFilterQuery(c)
	if !ok {
		return
	}
	options, err := dbpkg.Default().ListJavFilterOptions(
		c.Request.Context(),
		filterQuery.IdolIDs,
		filterQuery.TagIDs,
		filterQuery.Search,
		filterQuery.Prefix,
		nil,
		filterQuery.filters(),
		dbpkg.JavFilterOptionSearches{
			Prefix: strings.TrimSpace(c.Query("prefix_search")),
			Idol:   strings.TrimSpace(c.Query("idol_search")),
			Tag:    strings.TrimSpace(c.Query("tag_search")),
			Studio: strings.TrimSpace(c.Query("studio_search")),
			Series: strings.TrimSpace(c.Query("series_search")),
		},
		queryInt(c, "option_limit", 120),
	)
	if err != nil {
		logging.Error("list JAV filter options: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "加载 JAV 筛选候选项失败", "Failed to load JAV filter options")
		return
	}
	c.JSON(http.StatusOK, options)
}

func listJavPrefixes(c *gin.Context) {
	items, err := dbpkg.Default().ListJavPrefixes(c.Request.Context(), nil)
	if err != nil {
		logging.Error("list jav prefixes error: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "加载 JAV 番号前缀失败", "Failed to load JAV code prefixes")
		return
	}
	if items == nil {
		items = []dbpkg.JavPrefixSummary{}
	}
	c.JSON(http.StatusOK, items)
}

func getJavJavDBURL(c *gin.Context) {
	code := strings.TrimSpace(c.Query("code"))
	if code == "" {
		respondLocalizedError(c, http.StatusBadRequest, "番号不能为空", "JAV code is required")
		return
	}

	javdbURL, err := scrape.LookupJavDBURLByCode(c.Request.Context(), code)
	if err != nil {
		if errors.Is(err, scrape.ErrNotFound) {
			respondLocalizedError(c, http.StatusNotFound, "未找到对应的 JavDB 页面", "JavDB page was not found")
			return
		}
		logging.Error("lookup javdb url code=%s: %v", code, err)
		respondLocalizedError(c, http.StatusInternalServerError, "查询 JavDB 页面失败", "Failed to look up the JavDB page")
		return
	}
	c.JSON(http.StatusOK, gin.H{"url": javdbURL})
}

func redirectJavAvsox(c *gin.Context) {
	code := strings.TrimSpace(c.Query("code"))
	if code == "" {
		respondLocalizedError(c, http.StatusBadRequest, "番号不能为空", "JAV code is required")
		return
	}

	detailURL, err := scrape.LookupAvsoxURLByCode(c.Request.Context(), code)
	if err != nil {
		if errors.Is(err, scrape.ErrNotFound) {
			respondLocalizedError(c, http.StatusNotFound, "未找到对应的 Avsox 详情页", "Avsox detail page was not found")
			return
		}
		logging.Error("lookup avsox redirect code=%s: %v", code, err)
		respondLocalizedError(c, http.StatusBadGateway, "查询 Avsox 详情页失败", "Failed to look up the Avsox detail page")
		return
	}
	c.Redirect(http.StatusFound, detailURL)
}

func redirectJavDMM(c *gin.Context) {
	code := strings.TrimSpace(c.Query("code"))
	if code == "" {
		respondLocalizedError(c, http.StatusBadRequest, "番号不能为空", "JAV code is required")
		return
	}

	detailURL, err := scrape.LookupDMMURLByCode(c.Request.Context(), code)
	if err != nil || detailURL == "" {
		// DMM carries no DVD entry for this code (digital only, amateur, ...).
		// Send the user to DMM's own search so the click still lands usefully.
		if err != nil && !errors.Is(err, scrape.ErrNotFound) {
			logging.Error("lookup dmm url code=%s: %v", code, err)
		}
		c.Redirect(http.StatusFound, scrape.DMMSearchURLByCode(code))
		return
	}
	c.Redirect(http.StatusFound, detailURL)
}

func redirectJavMgstage(c *gin.Context) {
	code := strings.TrimSpace(c.Query("code"))
	if code == "" {
		respondLocalizedError(c, http.StatusBadRequest, "番号不能为空", "JAV code is required")
		return
	}

	detailURL, err := scrape.LookupMgstageURLByCode(c.Request.Context(), code)
	if err != nil || detailURL == "" {
		// MGS動画 only sells part of the catalogue; send the rest to its search.
		if err != nil && !errors.Is(err, scrape.ErrNotFound) {
			logging.Error("lookup mgstage url code=%s: %v", code, err)
		}
		c.Redirect(http.StatusFound, scrape.MgstageSearchURLByCode(code))
		return
	}
	c.Redirect(http.StatusFound, detailURL)
}

// getJavItem returns the detail used by reloads and direct detail links.
func getJavItem(c *gin.Context) {
	id, err := strconv.ParseInt(strings.TrimSpace(c.Param("id")), 10, 64)
	if err != nil || id <= 0 {
		respondLocalizedError(c, http.StatusBadRequest, "JAV 作品 ID 无效", "Invalid JAV item ID")
		return
	}
	item, err := dbpkg.Default().GetJav(c.Request.Context(), id, nil)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			respondLocalizedError(c, http.StatusNotFound, "JAV 作品不存在", "JAV item was not found")
			return
		}
		logging.Error("get JAV item id=%d: %v", id, err)
		respondLocalizedError(c, http.StatusInternalServerError, "加载 JAV 详情失败", "Failed to load JAV details")
		return
	}
	c.JSON(http.StatusOK, item)
}

func resolveJavSampleImages(c *gin.Context) {
	id, err := strconv.ParseInt(strings.TrimSpace(c.Param("id")), 10, 64)
	if err != nil || id <= 0 {
		respondLocalizedError(c, http.StatusBadRequest, "JAV 作品 ID 无效", "Invalid JAV item ID")
		return
	}

	item, err := dbpkg.Default().GetJav(c.Request.Context(), id, nil)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			respondLocalizedError(c, http.StatusNotFound, "JAV 作品不存在", "JAV item was not found")
			return
		}
		logging.Error("get JAV sample images item id=%d: %v", id, err)
		respondLocalizedError(c, http.StatusInternalServerError, "加载样品图失败", "Failed to load sample images")
		return
	}
	refresh := queryBool(c, "refresh", false)
	if !refresh && len(item.SampleImages) > 0 && !item.SampleImages.IsNotFound() {
		c.JSON(http.StatusOK, gin.H{"sample_images": item.SampleImages})
		return
	}

	var images models.JavSampleImages
	var lookupErr error
	lookup := javSampleImageLookupForItem(item)
	if refresh {
		images, lookupErr = lookupJavSampleImagesForRefresh(
			c.Request.Context(), item, lookup, validateJavSampleImageDetailURL)
	} else {
		images, lookupErr = lookupJavSampleImagesByProvider(
			c.Request.Context(),
			item.Code,
			lookup,
			validateJavSampleImageDetailURL,
		)
	}
	if len(images) == 0 {
		if lookupErr != nil {
			logging.Error("lookup JAV sample images code=%s: %v", item.Code, lookupErr)
			respondLocalizedError(c, http.StatusBadGateway, "样品图来源暂时不可用，请稍后重试", "Sample image providers are temporarily unavailable; try again later")
			return
		}
		if refresh {
			// 找不到另一组时保留原图，不能把已有剧照写成「未找到」
			respondLocalizedError(c, http.StatusNotFound, "未找到其他可用的剧照", "No alternative stills found")
			return
		}
		if err := dbpkg.Default().MarkJavSampleImagesNotFound(c.Request.Context(), item.ID); err != nil {
			logging.Error("mark JAV sample images not found id=%d code=%s: %v", item.ID, item.Code, err)
			respondLocalizedError(c, http.StatusInternalServerError, "保存样品图查询状态失败", "Failed to save sample image lookup state")
			return
		}
		c.JSON(http.StatusOK, gin.H{"sample_images": models.NewJavSampleImagesNotFound()})
		return
	}

	var stored models.JavSampleImages
	if refresh {
		stored, err = dbpkg.Default().ReplaceJavSampleImages(c.Request.Context(), item.ID, images)
	} else {
		stored, err = dbpkg.Default().SetJavSampleImagesIfEmpty(c.Request.Context(), item.ID, images)
	}
	if err != nil {
		logging.Error("save JAV sample images id=%d code=%s: %v", item.ID, item.Code, err)
		respondLocalizedError(c, http.StatusInternalServerError, "保存样品图失败", "Failed to save sample images")
		return
	}
	c.JSON(http.StatusOK, gin.H{"sample_images": stored})
}

type javSampleImageLookupFunc func(context.Context, string, scrape.Provider) (*scrape.JavInfo, error)
type javSampleImageURLValidator func(context.Context, string) (bool, error)

func isFC2Code(code string) bool {
	return strings.HasPrefix(strings.ToUpper(strings.TrimSpace(code)), "FC2-PPV-")
}

func lookupJavSampleImagesByProvider(
	ctx context.Context,
	code string,
	lookup javSampleImageLookupFunc,
	validateURL javSampleImageURLValidator,
) (models.JavSampleImages, error) {
	if strings.TrimSpace(code) == "" || lookup == nil || isFC2Code(code) {
		return models.JavSampleImages{}, nil
	}

	var lookupErrors []error
	providers := []scrape.Provider{scrape.ProviderJavMenu, scrape.ProviderJavBus}
	for _, provider := range providers {
		info, err := lookup(ctx, code, provider)
		if err != nil {
			if !errors.Is(err, scrape.ErrNotFound) {
				lookupErrors = append(lookupErrors, fmt.Errorf("%s: %w", provider.String(), err))
			}
			continue
		}
		images := javSampleImagesToModel(info)
		if len(images) == 0 {
			continue
		}

		detailURL := lastJavSampleImageDetailURL(images)
		if detailURL == "" || validateURL == nil {
			continue
		}
		valid, err := validateURL(ctx, detailURL)
		if err != nil {
			lookupErrors = append(lookupErrors, fmt.Errorf("%s sample image validation: %w", provider.String(), err))
			continue
		}
		if !valid {
			logging.Info("skip invalid JAV sample images provider=%s detail_url=%s", provider.String(), detailURL)
			continue
		}
		return images, nil
	}
	return models.JavSampleImages{}, errors.Join(lookupErrors...)
}

func lastJavSampleImageDetailURL(images models.JavSampleImages) string {
	for index := len(images) - 1; index >= 0; index-- {
		if detailURL := strings.TrimSpace(images[index].DetailURL); detailURL != "" {
			return detailURL
		}
	}
	return ""
}

func validateJavSampleImageDetailURL(ctx context.Context, detailURL string) (bool, error) {
	detailURL = strings.TrimSpace(detailURL)
	parsed, err := url.Parse(detailURL)
	if err != nil || parsed == nil || parsed.Hostname() == "" || (parsed.Scheme != "http" && parsed.Scheme != "https") {
		return false, nil
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, detailURL, nil)
	if err != nil {
		return false, fmt.Errorf("build request: %w", err)
	}
	util.SetJavImageRequestHeaders(req)

	resp, err := util.DefaultCachedHTTPClient().Do(req)
	if err != nil {
		return false, fmt.Errorf("request image: %w", err)
	}
	defer resp.Body.Close()

	switch resp.StatusCode {
	case http.StatusOK, http.StatusPartialContent:
	case http.StatusNotFound, http.StatusGone:
		return false, nil
	default:
		return false, fmt.Errorf("image returned %s", resp.Status)
	}

	body, _ := javdb.DecodeImageBody(resp.Body)
	header, err := io.ReadAll(io.LimitReader(body, 512))
	if err != nil {
		return false, fmt.Errorf("read image header: %w", err)
	}
	if len(header) == 0 {
		return false, nil
	}
	detectedType := strings.ToLower(http.DetectContentType(header))
	if strings.HasPrefix(detectedType, "image/") {
		return true, nil
	}
	declaredType := strings.ToLower(strings.TrimSpace(strings.Split(resp.Header.Get("Content-Type"), ";")[0]))
	return strings.HasPrefix(declaredType, "image/") && detectedType == "application/octet-stream", nil
}

func javSampleImagesToModel(info *scrape.JavInfo) models.JavSampleImages {
	if info == nil {
		return models.JavSampleImages{}
	}
	images := make(models.JavSampleImages, 0, len(info.SampleImages))
	seen := make(map[string]struct{}, len(info.SampleImages))
	for _, image := range info.SampleImages {
		thumbnailURL := strings.TrimSpace(image.ThumbnailURL)
		detailURL := strings.TrimSpace(image.DetailURL)
		if thumbnailURL == "" {
			thumbnailURL = detailURL
		}
		if detailURL == "" {
			detailURL = thumbnailURL
		}
		if thumbnailURL == "" {
			continue
		}
		key := thumbnailURL + "\x00" + detailURL
		if _, exists := seen[key]; exists {
			continue
		}
		seen[key] = struct{}{}
		images = append(images, models.JavSampleImage{
			ThumbnailURL: thumbnailURL,
			DetailURL:    detailURL,
		})
	}
	return images
}

// listJavTagFilterOptions accepts the same filters as GET /jav (search,
// idol_ids, tag_ids, prefix, studio_id, series_id, solo, actor_counts, movie_type,
// favorite_group_id, favorite_rating_min/max). With sort=random it requires seed
// and counts only the first limit works in that deterministic sample. Otherwise
// it ignores pagination and sort. Zero-count tags and AND tag semantics are retained.
// listJavDeletedRecords serves titles whose files are gone (deleted by the
// one-star cleanup or left behind by a removed library directory). They are
// hidden from every list, so global search asks for them explicitly.
func listJavRemovedIdols(c *gin.Context) {
	rows, err := dbpkg.Default().ListRemovedJavIdols(c.Request.Context(), c.Query("search"), queryInt(c, "limit", 8))
	if err != nil {
		logging.Error("list removed jav idols: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "读取已删女优失败", "Failed to load removed idols")
		return
	}
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, gin.H{"items": rows})
}

func listJavDeletedRecords(c *gin.Context) {
	rows, err := dbpkg.Default().ListJavDeletedRecords(c.Request.Context(), c.Query("search"), queryInt(c, "limit", 12))
	if err != nil {
		logging.Error("list deleted jav records: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "读取已删文件的记录失败", "Failed to load removed titles")
		return
	}
	if rows == nil {
		rows = []dbpkg.JavDeletedRecord{}
	}
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, gin.H{"items": rows})
}

func listJavTagFilterOptions(c *gin.Context) {
	query, ok := parseJavFilterQuery(c)
	if !ok {
		return
	}
	random := strings.EqualFold(strings.TrimSpace(c.Query("sort")), "random")
	seed, ok := parseJavRandomSeed(c, random)
	if !ok {
		return
	}
	if !random {
		seed = nil
	}
	tags, err := dbpkg.Default().ListJavTagFilterOptions(c.Request.Context(), query.IdolIDs, query.TagIDs, query.Search, query.Prefix, query.filters(), seed, queryInt(c, "limit", 100))
	if err != nil {
		logging.Error("list JAV tag filter options: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "加载 JAV 标签失败", "Failed to load JAV tags")
		return
	}
	if tags == nil {
		tags = []dbpkg.JavTagCount{}
	}
	c.JSON(http.StatusOK, tags)
}

func listJavTags(c *gin.Context) {
	tags, err := dbpkg.Default().ListJavTags(c.Request.Context(), nil)
	if err != nil {
		logging.Error("list jav tags error: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "加载 JAV 标签失败", "Failed to load JAV tags")
		return
	}
	if tags == nil {
		tags = []dbpkg.JavTagCount{}
	}
	c.JSON(http.StatusOK, tags)
}

func setJavTagFavorite(c *gin.Context) {
	tagID, err := strconv.ParseInt(strings.TrimSpace(c.Param("id")), 10, 64)
	if err != nil || tagID <= 0 {
		respondLocalizedError(c, http.StatusBadRequest, "标签 ID 无效", "Invalid tag ID")
		return
	}
	var req struct {
		IsFavorite bool `json:"is_favorite"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondLocalizedError(c, http.StatusBadRequest, "收藏参数无效", "Invalid favorite payload")
		return
	}
	if err := dbpkg.Default().SetJavTagFavorite(c.Request.Context(), tagID, req.IsFavorite); err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			respondLocalizedError(c, http.StatusNotFound, "标签不存在", "Tag not found")
			return
		}
		logging.Error("set jav tag favorite error: id=%d err=%v", tagID, err)
		respondLocalizedError(c, http.StatusInternalServerError, "更新标签收藏失败", "Failed to update tag favorite")
		return
	}
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, gin.H{"id": tagID, "is_favorite": req.IsFavorite})
}

func organizeJavTags(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 45*time.Second)
	defer cancel()

	genres, err := scrape.FetchJavBusGenreCategories(ctx)
	if err != nil {
		logging.Error("fetch javbus tag categories error: %v", err)
		respondLocalizedError(c, http.StatusBadGateway, "读取 JavBus 标签分类失败，请确认网络或代理可访问 JavBus", "Failed to read JavBus tag categories; check JavBus network or proxy access")
		return
	}
	result, err := dbpkg.Default().OrganizeJavTagCategories(ctx, genres)
	if err != nil {
		logging.Error("organize jav tag categories error: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "整理 JAV 标签分类失败", "Failed to organize JAV tag categories")
		return
	}
	c.JSON(http.StatusOK, result)
}

type javTagMergeRequest struct {
	TagIDs      []int64 `json:"tag_ids"`
	TargetTagID int64   `json:"target_tag_id"`
}

// mergeJavTags folds several tags into one canonical tag and remembers the
// change so it can be undone.
func mergeJavTags(c *gin.Context) {
	var req javTagMergeRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		respondLocalizedError(c, http.StatusBadRequest, "合并标签请求无效", "Invalid tag merge request")
		return
	}
	entry, err := dbpkg.Default().MergeJavTags(c.Request.Context(), req.TagIDs, req.TargetTagID)
	if err != nil {
		logging.Error("merge jav tags error: %v", err)
		respondLocalizedError(c, http.StatusBadRequest, "合并标签失败："+err.Error(), "Failed to merge tags: "+err.Error())
		return
	}
	c.JSON(http.StatusOK, entry)
}

func listJavTagMergeLogs(c *gin.Context) {
	logs, err := dbpkg.Default().ListJavTagMergeLogs(c.Request.Context(), queryInt(c, "limit", 30))
	if err != nil {
		logging.Error("list jav tag merge logs error: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "加载合并记录失败", "Failed to load merge history")
		return
	}
	c.JSON(http.StatusOK, logs)
}

func undoJavTagMerge(c *gin.Context) {
	var req struct {
		LogID int64 `json:"log_id"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || req.LogID <= 0 {
		respondLocalizedError(c, http.StatusBadRequest, "撤销合并请求无效", "Invalid merge undo request")
		return
	}
	if err := dbpkg.Default().UndoJavTagMerge(c.Request.Context(), req.LogID); err != nil {
		logging.Error("undo jav tag merge error: %v", err)
		respondLocalizedError(c, http.StatusBadRequest, "撤销合并失败："+err.Error(), "Failed to undo merge: "+err.Error())
		return
	}
	c.Status(http.StatusNoContent)
}

func listJavTagAliases(c *gin.Context) {
	aliases, err := dbpkg.Default().ListJavTagAliases(c.Request.Context(), int64(queryInt(c, "tag_id", 0)))
	if err != nil {
		logging.Error("list jav tag aliases error: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "加载标签别名失败", "Failed to load tag aliases")
		return
	}
	if aliases == nil {
		aliases = []models.JavTagAlias{}
	}
	c.JSON(http.StatusOK, aliases)
}

func addJavTagAliases(c *gin.Context) {
	var req struct {
		TagID   int64    `json:"tag_id"`
		Aliases []string `json:"aliases"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || req.TagID <= 0 {
		respondLocalizedError(c, http.StatusBadRequest, "添加别名请求无效", "Invalid alias request")
		return
	}
	result, err := dbpkg.Default().AddJavTagAliases(c.Request.Context(), req.TagID, req.Aliases)
	if err != nil {
		logging.Error("add jav tag aliases error: %v", err)
		respondLocalizedError(c, http.StatusBadRequest, "添加别名失败："+err.Error(), "Failed to add aliases: "+err.Error())
		return
	}
	c.JSON(http.StatusOK, result)
}

func deleteJavTagAlias(c *gin.Context) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id <= 0 {
		respondLocalizedError(c, http.StatusBadRequest, "别名 ID 无效", "Invalid alias id")
		return
	}
	if err := dbpkg.Default().DeleteJavTagAlias(c.Request.Context(), id); err != nil {
		logging.Error("delete jav tag alias error: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "删除别名失败", "Failed to delete alias")
		return
	}
	c.Status(http.StatusNoContent)
}

func listJavTagCategories(c *gin.Context) {
	categories, err := dbpkg.Default().ListJavTagCategories(c.Request.Context())
	if err != nil {
		logging.Error("list jav tag categories error: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "加载 JAV 标签分类失败", "Failed to load JAV tag categories")
		return
	}
	if categories == nil {
		categories = []models.JavTagCategory{}
	}
	c.JSON(http.StatusOK, categories)
}

func createJavTagCategory(c *gin.Context) {
	var req struct {
		Name string `json:"name"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondLocalizedError(c, http.StatusBadRequest, "创建标签分类请求无效", "Invalid tag category creation request")
		return
	}
	category, err := dbpkg.Default().CreateJavTagCategory(c.Request.Context(), req.Name)
	if err != nil {
		logging.Error("create jav tag category error: %v", err)
		respondLocalizedError(c, http.StatusBadRequest, "创建标签分类失败，名称可能为空或已存在", "Failed to create tag category; the name may be empty or already exist")
		return
	}
	c.JSON(http.StatusCreated, category)
}

func reorderJavTagCategories(c *gin.Context) {
	var req struct {
		CategoryIDs []int64 `json:"category_ids"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondLocalizedError(c, http.StatusBadRequest, "调整标签分类顺序请求无效", "Invalid tag category reorder request")
		return
	}
	if err := dbpkg.Default().ReorderJavTagCategories(c.Request.Context(), req.CategoryIDs); err != nil {
		logging.Error("reorder jav tag categories error: %v", err)
		respondLocalizedError(c, http.StatusBadRequest, "调整标签分类顺序失败", "Failed to reorder tag categories")
		return
	}
	c.Status(http.StatusNoContent)
}

func renameJavTagCategory(c *gin.Context) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id <= 0 {
		respondLocalizedError(c, http.StatusBadRequest, "标签分类 ID 无效", "Invalid tag category ID")
		return
	}
	var req struct {
		Name   string `json:"name"`
		Locked *bool  `json:"locked"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondLocalizedError(c, http.StatusBadRequest, "修改标签分类请求无效", "Invalid tag category update request")
		return
	}
	if req.Locked != nil {
		if err := dbpkg.Default().SetJavTagCategoryLocked(c.Request.Context(), id, *req.Locked); err != nil {
			logging.Error("lock jav tag category error: %v", err)
			respondLocalizedError(c, http.StatusBadRequest, "设置分类锁定失败", "Failed to update category lock")
			return
		}
	}
	if strings.TrimSpace(req.Name) == "" {
		if req.Locked != nil {
			c.Status(http.StatusNoContent)
			return
		}
		respondLocalizedError(c, http.StatusBadRequest, "分类名称不能为空", "Category name cannot be empty")
		return
	}
	if err := dbpkg.Default().RenameJavTagCategory(c.Request.Context(), id, req.Name); err != nil {
		logging.Error("rename jav tag category error: %v", err)
		respondLocalizedError(c, http.StatusBadRequest, "修改标签分类失败，名称可能为空或已存在", "Failed to rename tag category; the name may be empty or already exist")
		return
	}
	c.Status(http.StatusNoContent)
}

func deleteJavTagCategory(c *gin.Context) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id <= 0 {
		respondLocalizedError(c, http.StatusBadRequest, "标签分类 ID 无效", "Invalid tag category ID")
		return
	}
	if err := dbpkg.Default().DeleteJavTagCategory(c.Request.Context(), id); err != nil {
		logging.Error("delete jav tag category error: %v", err)
		respondLocalizedError(c, http.StatusBadRequest, "删除标签分类失败", "Failed to delete tag category")
		return
	}
	c.Status(http.StatusNoContent)
}

func assignJavTagsCategory(c *gin.Context) {
	var req struct {
		TagIDs     []int64 `json:"tag_ids"`
		CategoryID *int64  `json:"category_id"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondLocalizedError(c, http.StatusBadRequest, "批量调整标签分类请求无效", "Invalid batch tag category request")
		return
	}
	if err := dbpkg.Default().AssignJavTagsCategory(c.Request.Context(), req.TagIDs, req.CategoryID); err != nil {
		logging.Error("assign jav tag category error: %v", err)
		respondLocalizedError(c, http.StatusBadRequest, "批量调整标签分类失败", "Failed to assign tag categories")
		return
	}
	c.Status(http.StatusNoContent)
}

type javItemUpdateRequest struct {
	// Draft names are created inside the save transaction; cancel never calls
	// this endpoint, so nothing is persisted until the user actually saves.
	StudioName        string          `json:"studio_name"`
	SeriesName        string          `json:"series_name"`
	IdolNames         []string        `json:"idol_names"`
	ScrapedTagNames   []string        `json:"scraped_tag_names"`
	UserTagNames      []string        `json:"tag_names"`
	IsUncensored      json.RawMessage `json:"is_uncensored"` // omitted keeps, null resets to unknown
	Title             *string         `json:"title"`
	ZhTitle           *string         `json:"zh_title"`
	CoverURL          *string         `json:"cover_url"`
	TagIDs            *[]int64        `json:"tag_ids"`
	IdolIDs           *[]int64        `json:"idol_ids"`  // female actors
	ActorIDs          *[]int64        `json:"actor_ids"` // male actors
	ScrapedTagIDs     *[]int64        `json:"scraped_tag_ids"`
	StudioID          *int64          `json:"studio_id"`
	SeriesID          *int64          `json:"series_id"`
	ReleaseDate       *string         `json:"release_date"`
	DurationMin       *int            `json:"duration_min"`
	FavoriteRating    *float64        `json:"favorite_rating"`
	CoverCropPosition *float64        `json:"cover_crop_position"`
}

// bumpJavOrgasm 给一部作品记一次高潮（delta=+1）或撤销一次（delta=-1）。
// 计数语义见 db.BumpJavOrgasm；响应直接回读库后的状态，前端不必自己累加。
func bumpJavOrgasm(c *gin.Context) {
	id, err := strconv.ParseInt(strings.TrimSpace(c.Param("id")), 10, 64)
	if err != nil || id <= 0 {
		respondLocalizedError(c, http.StatusBadRequest, "JAV 作品 ID 无效", "Invalid JAV item ID")
		return
	}
	var req struct {
		Delta *int   `json:"delta"`
		At    *int64 `json:"at"`
	}
	// 空 body 也允许：缺省视为 +1，方便「点一下记一次」的客户端。
	if err := c.ShouldBindJSON(&req); err != nil && !errors.Is(err, io.EOF) {
		respondLocalizedError(c, http.StatusBadRequest, "请求体无效", "Invalid request body")
		return
	}
	if req.At != nil {
		if req.Delta != nil {
			respondLocalizedError(c, http.StatusBadRequest, "delta 和 at 不能同时传", "delta and at cannot be combined")
			return
		}
		at := *req.At
		if at <= 0 {
			respondLocalizedError(c, http.StatusBadRequest, "高潮时间无效", "Invalid orgasm time")
			return
		}
		count, lastAt, err := dbpkg.Default().SetJavOrgasmAt(c.Request.Context(), id, at)
		if err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				respondLocalizedError(c, http.StatusNotFound, "JAV 作品不存在", "JAV item does not exist")
				return
			}
			if errors.Is(err, dbpkg.ErrOrgasmNotRecorded) {
				respondLocalizedError(c, http.StatusBadRequest, "请先记录一次高潮再修改时间", "Record one orgasm before setting the time")
				return
			}
			logging.Error("set jav orgasm time id=%d at=%d: %v", id, at, err)
			respondLocalizedError(c, http.StatusInternalServerError, "修改高潮时间失败", "Failed to update the orgasm time")
			return
		}
		c.JSON(http.StatusOK, gin.H{"count": count, "last_at": lastAt})
		return
	}
	delta := 1
	if req.Delta != nil {
		delta = *req.Delta
		if delta != 1 && delta != -1 {
			respondLocalizedError(c, http.StatusBadRequest, "delta 只能是 1 或 -1", "delta must be 1 or -1")
			return
		}
	}
	count, lastAt, err := dbpkg.Default().BumpJavOrgasm(c.Request.Context(), id, delta)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			respondLocalizedError(c, http.StatusNotFound, "JAV 作品不存在", "JAV item does not exist")
			return
		}
		logging.Error("bump jav orgasm id=%d delta=%d: %v", id, delta, err)
		respondLocalizedError(c, http.StatusInternalServerError, "记录高潮次数失败", "Failed to record the orgasm count")
		return
	}
	c.JSON(http.StatusOK, gin.H{"count": count, "last_at": lastAt})
}

func updateJavItem(c *gin.Context) {
	id, err := strconv.ParseInt(strings.TrimSpace(c.Param("id")), 10, 64)
	if err != nil || id <= 0 {
		respondLocalizedError(c, http.StatusBadRequest, "JAV 作品 ID 无效", "Invalid JAV item ID")
		return
	}

	var req javItemUpdateRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		respondLocalizedError(c, http.StatusBadRequest, "修改 JAV 信息请求无效", "Invalid JAV item update request")
		return
	}
	filterQuery, ok := parseJavFilterQuery(c)
	if !ok {
		return
	}

	// An omitted movie type keeps the current value; explicit null resets it to
	// the unknown (third) state. Invalid JSON is rejected instead of being
	// silently treated as "no change".
	var isUncensored *bool
	if req.IsUncensored != nil {
		if err := json.Unmarshal(req.IsUncensored, &isUncensored); err != nil {
			respondLocalizedError(c, http.StatusBadRequest, "影片类型无效", "Invalid movie type")
			return
		}
	}

	var releaseUnix *int64
	if req.ReleaseDate != nil {
		parsed, err := parseJavEditReleaseUnix(*req.ReleaseDate)
		if err != nil {
			respondLocalizedError(c, http.StatusBadRequest, "发行日期格式必须为 YYYY-MM-DD", "Release date must use the YYYY-MM-DD format")
			return
		}
		releaseUnix = &parsed
	}

	if req.CoverURL != nil {
		coverURL := strings.TrimSpace(*req.CoverURL)
		if coverURL != "" {
			cfg := common.CurrentConfig()
			if cfg == nil {
				respondLocalizedError(c, http.StatusInternalServerError, "应用配置尚未加载", "Application configuration is not loaded")
				return
			}
			item, err := dbpkg.Default().GetJav(c.Request.Context(), id, nil)
			if err != nil {
				logging.Error("get jav for cover update error: %v", err)
				respondLocalizedError(c, http.StatusBadRequest, "读取 JAV 作品信息失败", "Failed to load the JAV item")
				return
			}
			ctx, cancel := context.WithTimeout(c.Request.Context(), 45*time.Second)
			defer cancel()
			if err := cover.DownloadFromURL(ctx, cfg.JavCoverDir, item.Code, coverURL); err != nil {
				respondLocalizedError(c, http.StatusBadRequest, "下载 JAV 封面失败，请检查图片地址", "Failed to download the JAV cover; check the image URL")
				return
			}
		}
	}

	updated, err := dbpkg.Default().UpdateJav(c.Request.Context(), id, dbpkg.JavUpdateInput{
		Title:             req.Title,
		ZhTitle:           req.ZhTitle,
		StudioID:          req.StudioID,
		SeriesID:          req.SeriesID,
		StudioName:        req.StudioName,
		SeriesName:        req.SeriesName,
		IdolNames:         req.IdolNames,
		ScrapedTagNames:   req.ScrapedTagNames,
		UserTagNames:      req.UserTagNames,
		IsUncensored:      isUncensored,
		ClearMovieType:    req.IsUncensored != nil && isUncensored == nil,
		IdolIDs:           req.IdolIDs,
		ActorIDs:          req.ActorIDs,
		UserTagIDs:        req.TagIDs,
		ScrapedTagIDs:     req.ScrapedTagIDs,
		ReleaseUnix:       releaseUnix,
		DurationMin:       req.DurationMin,
		FavoriteRating:    req.FavoriteRating,
		CoverCropPosition: req.CoverCropPosition,
	}, nil)
	if err != nil {
		logging.Error("update jav item error: %v", err)
		respondLocalizedError(c, http.StatusBadRequest, "保存 JAV 作品信息失败", "Failed to save JAV item information")
		return
	}
	if c.Request.URL.RawQuery != "" {
		matches, err := dbpkg.Default().JavMatchesFilter(c.Request.Context(), id, filterQuery.IdolIDs, filterQuery.TagIDs, filterQuery.Search, filterQuery.Prefix, filterQuery.filters())
		if err == nil {
			c.JSON(http.StatusOK, struct {
				*models.Jav
				MatchesFilter bool `json:"matches_filter"`
			}{updated, matches})
			return
		}
		// The edit already committed. Let the client recheck the full list.
		logging.Error("check saved jav filter id=%d: %v", id, err)
	}
	c.JSON(http.StatusOK, updated)
}

func parseJavEditReleaseUnix(raw string) (int64, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return 0, nil
	}
	t, err := time.Parse("2006-01-02", raw)
	if err != nil {
		return 0, errors.New("release_date must be YYYY-MM-DD")
	}
	return t.Unix(), nil
}

func createJavTag(c *gin.Context) {
	var req struct {
		Name string `json:"name"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondLocalizedError(c, http.StatusBadRequest, "创建 JAV 标签请求无效", "Invalid JAV tag creation request")
		return
	}

	tag, err := dbpkg.Default().CreateJavTag(c.Request.Context(), req.Name)
	if err != nil {
		logging.Error("create jav tag error: %v", err)
		respondLocalizedError(c, http.StatusBadRequest, "创建 JAV 标签失败，标签名称可能为空或已存在", "Failed to create JAV tag; the name may be empty or already exist")
		return
	}
	c.JSON(http.StatusCreated, dbpkg.JavTagCount{
		ID:             tag.ID,
		Name:           tag.Name,
		SimplifiedName: util.SimplifyChineseName(tag.Name),
		Provider:       tag.Provider,
		Count:          0,
	})
}

func createJavScrapedTag(c *gin.Context) {
	var req struct {
		Name string `json:"name"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondLocalizedError(c, http.StatusBadRequest, "创建刮削标签请求无效", "Invalid scraped tag creation request")
		return
	}

	tag, err := dbpkg.Default().CreateJavScrapedTag(c.Request.Context(), req.Name)
	if err != nil {
		logging.Error("create scraped jav tag error: %v", err)
		respondLocalizedError(c, http.StatusBadRequest, "创建刮削标签失败，标签名称可能为空", "Failed to create scraped tag; the name may be empty")
		return
	}
	c.JSON(http.StatusCreated, dbpkg.JavTagCount{
		ID:             tag.ID,
		Name:           tag.Name,
		SimplifiedName: util.SimplifyChineseName(tag.Name),
		Provider:       int(scrape.ProviderManualScrape),
		Count:          0,
	})
}

func renameJavTag(c *gin.Context) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil {
		respondLocalizedError(c, http.StatusBadRequest, "JAV 标签 ID 无效", "Invalid JAV tag ID")
		return
	}

	var req struct {
		Name string `json:"name"`
		// Color 为空字符串表示清掉自定义颜色；nil 表示这次不改颜色。
		Color *string `json:"color"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondLocalizedError(c, http.StatusBadRequest, "修改 JAV 标签请求无效", "Invalid JAV tag update request")
		return
	}
	if req.Color != nil {
		if err := dbpkg.Default().SetJavTagColor(c.Request.Context(), id, *req.Color); err != nil {
			logging.Error("set jav tag colour error: %v", err)
			respondLocalizedError(c, http.StatusBadRequest, "设置标签颜色失败，颜色格式应为 #RRGGBB", "Failed to set the tag colour; use #RRGGBB")
			return
		}
	}
	if strings.TrimSpace(req.Name) == "" {
		if req.Color != nil {
			c.Status(http.StatusNoContent)
			return
		}
		respondLocalizedError(c, http.StatusBadRequest, "标签名称不能为空", "Tag name cannot be empty")
		return
	}

	if err := dbpkg.Default().RenameJavTag(c.Request.Context(), id, req.Name); err != nil {
		logging.Error("rename jav tag error: %v", err)
		respondLocalizedError(c, http.StatusBadRequest, "重命名 JAV 标签失败，标签名称可能为空或已存在", "Failed to rename JAV tag; the name may be empty or already exist")
		return
	}
	c.Status(http.StatusNoContent)
}

func setJavTagsColor(c *gin.Context) {
	var req struct {
		TagIDs []int64 `json:"tag_ids"`
		Color  string  `json:"color"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondLocalizedError(c, http.StatusBadRequest, "设置标签颜色请求无效", "Invalid tag colour request")
		return
	}
	if err := dbpkg.Default().SetJavTagColors(c.Request.Context(), req.TagIDs, req.Color); err != nil {
		logging.Error("set jav tags colour error: %v", err)
		respondLocalizedError(c, http.StatusBadRequest, "设置标签颜色失败，颜色格式应为 #RRGGBB", "Failed to set tag colours; use #RRGGBB")
		return
	}
	c.Status(http.StatusNoContent)
}

func createJavTagSnapshot(c *gin.Context) {
	var req struct {
		Name string `json:"name"`
	}
	_ = c.ShouldBindJSON(&req)
	snapshot, err := dbpkg.Default().CreateJavTagSnapshot(c.Request.Context(), req.Name)
	if err != nil {
		logging.Error("create jav tag snapshot error: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "保存标签快照失败", "Failed to save the tag snapshot")
		return
	}
	c.JSON(http.StatusOK, snapshot)
}

func listJavTagSnapshots(c *gin.Context) {
	snapshots, err := dbpkg.Default().ListJavTagSnapshots(c.Request.Context())
	if err != nil {
		logging.Error("list jav tag snapshots error: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "加载标签快照失败", "Failed to load tag snapshots")
		return
	}
	if snapshots == nil {
		snapshots = []dbpkg.JavTagSnapshotSummary{}
	}
	c.JSON(http.StatusOK, snapshots)
}

func restoreJavTagSnapshot(c *gin.Context) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id <= 0 {
		respondLocalizedError(c, http.StatusBadRequest, "快照 ID 无效", "Invalid snapshot id")
		return
	}
	if err := dbpkg.Default().RestoreJavTagSnapshot(c.Request.Context(), id); err != nil {
		logging.Error("restore jav tag snapshot error: %v", err)
		respondLocalizedError(c, http.StatusBadRequest, "恢复标签快照失败："+err.Error(), "Failed to restore the tag snapshot: "+err.Error())
		return
	}
	c.Status(http.StatusNoContent)
}

func deleteJavTagSnapshot(c *gin.Context) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id <= 0 {
		respondLocalizedError(c, http.StatusBadRequest, "快照 ID 无效", "Invalid snapshot id")
		return
	}
	if err := dbpkg.Default().DeleteJavTagSnapshot(c.Request.Context(), id); err != nil {
		logging.Error("delete jav tag snapshot error: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "删除标签快照失败", "Failed to delete the tag snapshot")
		return
	}
	c.Status(http.StatusNoContent)
}

func listLtxlibPending(c *gin.Context) {
	limit := 0
	if raw := c.Query("limit"); raw != "" {
		limit, _ = strconv.Atoi(raw)
	}
	items, err := dbpkg.Default().ListLtxlibPending(c.Request.Context(), limit)
	if err != nil {
		logging.Error("list ltxlib pending error: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "加载待核对 ltxlib 的作品失败", "Failed to list works pending ltxlib check")
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

func saveLtxlibCoverage(c *gin.Context) {
	var req struct {
		Found    []string `json:"found"`
		Missing  []string `json:"missing"`
		Favorite bool     `json:"favorite"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondLocalizedError(c, http.StatusBadRequest, "ltxlib 收录结果格式无效", "Invalid ltxlib coverage payload")
		return
	}
	result, err := dbpkg.Default().RecordLtxlibCoverage(c.Request.Context(), req.Found, req.Missing, req.Favorite)
	if err != nil {
		logging.Error("save ltxlib coverage error: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "保存 ltxlib 收录结果失败", "Failed to save ltxlib coverage")
		return
	}
	c.JSON(http.StatusOK, result)
}

func getLtxlibStats(c *gin.Context) {
	stats, err := dbpkg.Default().LtxlibStats(c.Request.Context())
	if err != nil {
		logging.Error("load ltxlib stats error: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "加载 ltxlib 统计失败", "Failed to load ltxlib stats")
		return
	}
	c.JSON(http.StatusOK, stats)
}

func createScrapePrioritySnapshot(c *gin.Context) {
	var req struct {
		Name string `json:"name"`
	}
	_ = c.ShouldBindJSON(&req)
	snapshot, err := dbpkg.Default().CreateScrapePrioritySnapshot(c.Request.Context(), req.Name)
	if err != nil {
		logging.Error("create scrape priority snapshot error: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "保存刮削顺序快照失败", "Failed to save the priority snapshot")
		return
	}
	c.JSON(http.StatusOK, snapshot)
}

func listScrapePrioritySnapshots(c *gin.Context) {
	items, err := dbpkg.Default().ListScrapePrioritySnapshots(c.Request.Context())
	if err != nil {
		logging.Error("list scrape priority snapshots error: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "加载刮削顺序快照失败", "Failed to load priority snapshots")
		return
	}
	if items == nil {
		items = []dbpkg.ScrapePrioritySnapshotSummary{}
	}
	c.JSON(http.StatusOK, items)
}

func restoreScrapePrioritySnapshot(c *gin.Context) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id <= 0 {
		respondLocalizedError(c, http.StatusBadRequest, "快照 ID 无效", "Invalid snapshot id")
		return
	}
	if err := dbpkg.Default().RestoreScrapePrioritySnapshot(c.Request.Context(), id); err != nil {
		logging.Error("restore scrape priority snapshot error: %v", err)
		respondLocalizedError(c, http.StatusBadRequest, "恢复刮削顺序快照失败："+err.Error(), "Failed to restore the priority snapshot: "+err.Error())
		return
	}
	c.Status(http.StatusNoContent)
}

func deleteScrapePrioritySnapshot(c *gin.Context) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id <= 0 {
		respondLocalizedError(c, http.StatusBadRequest, "快照 ID 无效", "Invalid snapshot id")
		return
	}
	if err := dbpkg.Default().DeleteScrapePrioritySnapshot(c.Request.Context(), id); err != nil {
		logging.Error("delete scrape priority snapshot error: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "删除刮削顺序快照失败", "Failed to delete the priority snapshot")
		return
	}
	c.Status(http.StatusNoContent)
}

func deleteJavTag(c *gin.Context) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil {
		respondLocalizedError(c, http.StatusBadRequest, "JAV 标签 ID 无效", "Invalid JAV tag ID")
		return
	}

	if err := dbpkg.Default().DeleteJavTag(c.Request.Context(), id); err != nil {
		logging.Error("delete jav tag error: %v", err)
		respondLocalizedError(c, http.StatusBadRequest, "删除 JAV 标签失败", "Failed to delete JAV tag")
		return
	}
	c.Status(http.StatusNoContent)
}

type javTagRequest struct {
	JavIDs []int64 `json:"jav_ids"`
	TagID  int64   `json:"tag_id"`
}

type javTagsReplaceRequest struct {
	JavIDs []int64 `json:"jav_ids"`
	TagIDs []int64 `json:"tag_ids"`
}

type javTagsBatchDeleteRequest struct {
	TagIDs []int64 `json:"tag_ids"`
}

func addJavTagsToItems(c *gin.Context) {
	var req javTagRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		respondLocalizedError(c, http.StatusBadRequest, "添加 JAV 标签请求无效", "Invalid add-JAV-tag request")
		return
	}
	if req.TagID <= 0 {
		respondLocalizedError(c, http.StatusBadRequest, "JAV 标签 ID 无效", "Invalid JAV tag ID")
		return
	}
	if err := dbpkg.Default().AddJavTagToJavs(c.Request.Context(), req.TagID, req.JavIDs); err != nil {
		logging.Error("add jav tag error: %v", err)
		respondLocalizedError(c, http.StatusBadRequest, "添加 JAV 标签失败", "Failed to add JAV tag")
		return
	}
	c.Status(http.StatusNoContent)
}

func removeJavTagsFromItems(c *gin.Context) {
	var req javTagRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		respondLocalizedError(c, http.StatusBadRequest, "移除 JAV 标签请求无效", "Invalid remove-JAV-tag request")
		return
	}
	if req.TagID <= 0 {
		respondLocalizedError(c, http.StatusBadRequest, "JAV 标签 ID 无效", "Invalid JAV tag ID")
		return
	}
	if err := dbpkg.Default().RemoveJavTagFromJavs(c.Request.Context(), req.TagID, req.JavIDs); err != nil {
		logging.Error("remove jav tag error: %v", err)
		respondLocalizedError(c, http.StatusBadRequest, "移除 JAV 标签失败", "Failed to remove JAV tag")
		return
	}
	c.Status(http.StatusNoContent)
}

func replaceJavTagsForItems(c *gin.Context) {
	var req javTagsReplaceRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		respondLocalizedError(c, http.StatusBadRequest, "更新 JAV 标签请求无效", "Invalid JAV tag update request")
		return
	}
	if len(req.JavIDs) == 0 {
		respondLocalizedError(c, http.StatusBadRequest, "JAV 作品 ID 不能为空", "JAV item IDs are required")
		return
	}
	if err := dbpkg.Default().ReplaceJavUserTags(c.Request.Context(), req.JavIDs, req.TagIDs); err != nil {
		logging.Error("replace jav tags error: %v", err)
		respondLocalizedError(c, http.StatusBadRequest, "更新 JAV 标签失败", "Failed to update JAV tags")
		return
	}
	c.Status(http.StatusNoContent)
}

func reorderJavTags(c *gin.Context) {
	var req struct {
		TagIDs []int64 `json:"tag_ids"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondLocalizedError(c, http.StatusBadRequest, "调整标签顺序请求无效", "Invalid tag reorder request")
		return
	}
	if err := dbpkg.Default().SetJavTagOrder(c.Request.Context(), req.TagIDs); err != nil {
		logging.Error("reorder jav tags error: %v", err)
		respondLocalizedError(c, http.StatusBadRequest, "调整标签顺序失败", "Failed to reorder tags")
		return
	}
	c.Status(http.StatusNoContent)
}

func deleteJavTagsBatch(c *gin.Context) {
	var req javTagsBatchDeleteRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		respondLocalizedError(c, http.StatusBadRequest, "批量删除 JAV 标签请求无效", "Invalid batch JAV tag deletion request")
		return
	}
	if len(req.TagIDs) == 0 {
		respondLocalizedError(c, http.StatusBadRequest, "JAV 标签 ID 不能为空", "JAV tag IDs are required")
		return
	}
	if err := dbpkg.Default().DeleteJavTags(c.Request.Context(), req.TagIDs); err != nil {
		logging.Error("delete jav tags error: %v", err)
		respondLocalizedError(c, http.StatusBadRequest, "批量删除 JAV 标签失败", "Failed to delete JAV tags")
		return
	}
	c.Status(http.StatusNoContent)
}
