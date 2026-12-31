package db

import (
	"context"
	"errors"
	"fmt"
	"math"
	"os"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"javboss/internal/common/logging"
	"javboss/internal/jav/scrape/metadata"
	"javboss/internal/models"
	"javboss/internal/util"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// JavTagCount represents a JAV tag with associated work count.
type JavTagCount struct {
	ID             int64  `json:"id"`
	Name           string `json:"name"`
	SimplifiedName string `json:"simplified_name,omitempty"`
	CategoryID     *int64 `json:"category_id,omitempty"`
	Category       string `json:"category,omitempty"`
	Provider       int    `json:"provider"`
	IsUser         bool   `json:"is_user"`
	Count          int64  `json:"count"`
	IsFavorite     bool   `json:"is_favorite"`
	SortOrder      int    `json:"sort_order"`
	Color          string `json:"color,omitempty"`
	// Aliases carries every merged-away spelling of the tag in both the original
	// and simplified form, so any tag search box (global search, tag manager,
	// filter editor) can resolve "内衣" to the surviving "ランジェリーナ" without
	// each caller re-implementing the traditional/simplified fold.
	Aliases []string `json:"aliases,omitempty"`
}

// JavTagOrganizeResult summarizes a JavBus category import.
type JavTagOrganizeResult struct {
	RemoteTagCount    int `json:"remote_tag_count"`
	MatchedTagCount   int `json:"matched_tag_count"`
	UpdatedTagCount   int `json:"updated_tag_count"`
	UnmatchedTagCount int `json:"unmatched_tag_count"`
	MergedTagCount    int `json:"merged_tag_count"`
	LockedTagCount    int `json:"locked_tag_count"`
}

// JavPrefixSummary represents an aggregated JAV code prefix.
type JavPrefixSummary struct {
	Prefix       string `json:"prefix"`
	StudioID     *int64 `json:"studio_id"`
	StudioName   string `json:"studio_name"`
	IsUncensored *bool  `json:"is_uncensored"`
	WorkCount    int64  `json:"work_count"`
	SampleCode   string `json:"sample_code"`
}

// JavStudioCodePrefixSummary represents a code prefix attached to a studio.
type JavStudioCodePrefixSummary struct {
	Prefix    string `json:"prefix"`
	WorkCount int64  `json:"work_count"`
}

// JavFilterOptionSearches contains independent searches for each filter facet.
type JavFilterOptionSearches struct {
	Prefix string
	Idol   string
	Tag    string
	Studio string
	Series string
}

// JavFilterOptions contains filter candidates whose counts are scoped to the
// currently matching JAV works. A candidate count is the result size after
// adding that candidate to the current filters.
type JavFilterOptions struct {
	Total     int64              `json:"total"`
	SoloCount int64              `json:"solo_count"`
	Prefixes  []JavPrefixSummary `json:"prefixes"`
	Idols     []JavIdolSummary   `json:"idols"`
	Tags      []JavTagCount      `json:"tags"`
	Studios   []JavStudioSummary `json:"studios"`
	Series    []JavSeriesSummary `json:"series"`
}

func javCodePrefixSQL(column string) string {
	return fmt.Sprintf("CASE WHEN INSTR(%[1]s, '-') > 1 AND (INSTR(%[1]s, '_') = 0 OR INSTR(%[1]s, '-') < INSTR(%[1]s, '_')) THEN UPPER(SUBSTR(%[1]s, 1, INSTR(%[1]s, '-') - 1)) WHEN INSTR(%[1]s, '_') > 1 THEN UPPER(SUBSTR(%[1]s, 1, INSTR(%[1]s, '_') - 1)) ELSE '' END", column)
}

// JavScanVideo contains the fields the scanner needs to resolve or refresh JAV metadata.
type JavScanVideo struct {
	Revision          string    `gorm:"column:revision"`
	LocationID        int64     `gorm:"column:location_id"`
	VideoID           int64     `gorm:"column:video_id"`
	Filename          string    `gorm:"column:filename"`
	JavID             *int64    `gorm:"column:jav_id"`
	JavCode           string    `gorm:"column:jav_code"`
	UpdatedAt         time.Time `gorm:"column:updated_at"`
	DurationSec       int64     `gorm:"column:duration_sec"`
	JavScrapeOverride string    `gorm:"column:jav_scrape_override"`
	DirectoryPath     string    `gorm:"column:directory_path"`
	RelativePath      string    `gorm:"column:relative_path"`
}

// JavUpdateInput contains user-editable JAV metadata fields.
type JavUpdateInput struct {
	// Draft names from the edit dialog are resolved to rows inside the same
	// transaction, so cancelling (which never calls UpdateJav) persists nothing.
	StudioName        string
	SeriesName        string
	IdolNames         []string
	ScrapedTagNames   []string
	UserTagNames      []string
	IsUncensored      *bool // nil keeps the stored value unless ClearMovieType is set
	ClearMovieType    bool  // explicit null resets is_uncensored to unknown
	Title             *string
	ZhTitle           *string
	StudioID          *int64
	SeriesID          *int64
	IdolIDs           *[]int64 // Complete set of female actors (gender=female).
	ActorIDs          *[]int64 // Complete set of male actors (gender=male).
	UserTagIDs        *[]int64
	ScrapedTagIDs     *[]int64
	ReleaseUnix       *int64
	DurationMin       *int
	FavoriteRating    *float64
	CoverCropPosition *float64 // Horizontal position from 0 (left) to 1 (right).
}

// JavIdolUpdateInput contains user-editable JAV idol profile fields.
type JavIdolUpdateInput struct {
	Name        string
	RomanName   string
	ChineseName string
	HeightCM    *int
	WeightKG    *int
	BirthDate   *time.Time
	Bust        *int
	Waist       *int
	Hips        *int
	Cup         *int
	// DebutYear / RetireYear are hand-editable career years; nil leaves the
	// stored value untouched, and a zero pointer clears it.
	DebutYear  *int
	RetireYear *int
	Aliases    []string
	// ExpectedGender rejects edits made through another gender's endpoint.
	// Empty keeps the legacy behaviour for callers that do not distinguish actors.
	ExpectedGender string
}

// JavStudioUpdateInput contains user-editable JAV studio fields.
type JavStudioUpdateInput struct {
	Name    string
	Aliases []string
}

// JavEnrichmentItem contains a JAV row that needs metadata backfill.
type JavEnrichmentItem struct {
	ID           int64  `gorm:"column:id"`
	Code         string `gorm:"column:code"`
	ReleaseUnix  int64  `gorm:"column:release_unix"`
	StudioID     *int64 `gorm:"column:studio_id"`
	SeriesID     *int64 `gorm:"column:series_id"`
	NoSeries     bool   `gorm:"column:no_series"`
	IsUncensored *bool  `gorm:"column:is_uncensored"`
}

// GetJav returns one JAV record with visible files and tags.
func (store *Store) GetJav(ctx context.Context, javID int64, directoryIDs []int64) (*models.Jav, error) {
	if javID <= 0 {
		return nil, errors.New("jav id must be positive")
	}

	var item models.Jav
	query := store.conn.WithContext(ctx).
		Preload("Studio").
		Preload("Idols").
		Preload("Series").
		Where("id = ?", javID)
	if err := query.First(&item).Error; err != nil {
		return nil, fmt.Errorf("get jav: %w", err)
	}
	items := []models.Jav{item}
	if err := store.attachJavLocationVideos(ctx, items, directoryIDs); err != nil {
		return nil, err
	}
	if err := store.attachVisibleJavTags(ctx, items); err != nil {
		return nil, err
	}
	if err := store.attachJavIdolWorkCounts(ctx, items); err != nil {
		return nil, err
	}
	if err := store.attachJavFavoriteCounts(ctx, items); err != nil {
		return nil, err
	}
	return &items[0], nil
}

// javWorkAgeWhere builds the "actress age when the work came out" predicate.
// The age is release year minus birth year; comparing EXISTS(...) itself would
// just test 0/1, so the comparison has to sit inside the subquery.
func javWorkAgeWhere(op string) string {
	return `EXISTS (SELECT 1 FROM jav_idol_map wam
	JOIN jav_idol wai ON wai.id = wam.jav_idol_id
	WHERE wam.jav_id = jav.id AND wai.birth_date IS NOT NULL AND jav.release_unix > 0
	  AND (CAST(strftime('%Y', jav.release_unix, 'unixepoch', '+8 hours') AS INTEGER)
	       - CAST(strftime('%Y', wai.birth_date) AS INTEGER)) ` + op + ` ?)`
}

// SearchJav lists Jav metadata filtered by idol IDs/tag IDs/search with pagination and sorting.
func (store *Store) SearchJav(ctx context.Context, idolIDs []int64, tagIDs []int64, search, sort string, limit, offset int, seed *int64, directoryIDs []int64, filterIDs ...int64) ([]models.Jav, int64, error) {
	return store.SearchJavWithPrefix(ctx, idolIDs, tagIDs, search, "", sort, limit, offset, seed, directoryIDs, filterIDs...)
}

// JavSearchFilters contains optional filters for a JAV list query.
type JavSearchFilters struct {
	StudioID int64
	SeriesID int64
	SoloOnly bool
	// Watched filters by watch state: "watched" keeps works with recorded watch
	// time, "unwatched" keeps never-played works, empty means no filter.
	Watched           string
	ActorCounts       []int64
	MovieType         string
	FavoriteGroupID   int64
	FavoriteRatingMin *float64
	FavoriteRatingMax *float64
	// FavoriteRatings holds exact half-point ratings selected in the filter.
	FavoriteRatings []float64
	// WorkAgeMin/Max filter on how old the actress was when the work was
	// released (release year minus birth year).
	WorkAgeMin *int
	WorkAgeMax *int
	// FavoriteOnly keeps works that sit in a favourite group.
	FavoriteOnly bool
	// FavoriteExclude drops works that sit in any favourite group.
	FavoriteExclude bool
	// FavoriteActress keeps works whose cast includes an actress that sits in
	// any favourite group (the "收藏女优的全部作品" shortcut).
	FavoriteActress bool
	// FavoriteActressExclude drops works whose cast includes an actress in any
	// favourite group.
	FavoriteActressExclude bool
	// OrgasmMin keeps works whose recorded orgasm count is at least this
	// value ("高潮次数不少于 N"); nil means no filter.
	OrgasmMin *int
}

// SearchJavWithPrefix lists Jav metadata filtered by an exact code prefix plus other filters.
func (store *Store) SearchJavWithPrefix(ctx context.Context, idolIDs []int64, tagIDs []int64, search, prefix, sort string, limit, offset int, seed *int64, directoryIDs []int64, filterIDs ...int64) ([]models.Jav, int64, error) {
	studioID, seriesID, soloOnly, favoriteGroupID := javFilterOptions(filterIDs)
	return store.SearchJavWithPrefixFilters(ctx, idolIDs, tagIDs, search, prefix, sort, limit, offset, seed, directoryIDs, JavSearchFilters{
		StudioID:        studioID,
		SeriesID:        seriesID,
		SoloOnly:        soloOnly,
		FavoriteGroupID: favoriteGroupID,
	})
}

// SearchJavWithPrefixFilters lists JAV metadata using the complete filter set.
func (store *Store) SearchJavWithPrefixFilters(ctx context.Context, idolIDs []int64, tagIDs []int64, search, prefix, sort string, limit, offset int, seed *int64, directoryIDs []int64, filters JavSearchFilters) ([]models.Jav, int64, error) {
	if limit <= 0 {
		limit = 100
	}
	if offset < 0 {
		offset = 0
	}

	idolIDs = uniqueInt64s(idolIDs)
	tagIDs = uniqueInt64s(tagIDs)
	search = strings.TrimSpace(search)
	prefix = normalizeJavCodePrefix(prefix)
	sort = strings.ToLower(strings.TrimSpace(sort))

	filtered := store.buildJavFilter(ctx, idolIDs, tagIDs, search, prefix, directoryIDs, filters)

	// Count on a cloned query to avoid mutating the main one.
	countBase := store.buildJavFilter(ctx, idolIDs, tagIDs, search, prefix, directoryIDs, filters)
	countQuery := countBase.Select("DISTINCT jav.id")
	var total int64
	if err := countQuery.Count(&total).Error; err != nil {
		return nil, 0, fmt.Errorf("count jav: %w", err)
	}

	var items []models.Jav
	order := "jav.created_at DESC, jav.id DESC"
	var orderExpr clause.Expr
	useExpr := false
	switch sort {
	case "code", "code_asc":
		order = "jav.code ASC, jav.id ASC"
	case "code_desc":
		order = "jav.code DESC, jav.id DESC"
	case "video_count", "video_count_desc", "video_count_asc":
		countSQL := "(SELECT COUNT(*) FROM video_location vl JOIN directory d ON d.id = vl.directory_id WHERE vl.jav_id = jav.id AND " + activeDirectoryWhereSQL("d") + directoryFilterSQL("vl", directoryIDs) + ")"
		if sort == "video_count_asc" {
			orderExpr = clause.Expr{SQL: countSQL + " ASC, jav.created_at ASC, jav.id ASC"}
		} else {
			orderExpr = clause.Expr{SQL: countSQL + " DESC, jav.created_at DESC, jav.id DESC"}
		}
		useExpr = true
	case "duration", "duration_desc":
		order = "jav.duration_min DESC, jav.created_at DESC, jav.id DESC"
	case "duration_asc":
		order = "jav.duration_min ASC, jav.created_at ASC, jav.id ASC"
	case "watched", "watched_desc", "play_count", "play_count_desc":
		// Legacy play-count sort values now use the JAV's cumulative watch time.
		order = "jav.watched_ms DESC, jav.created_at DESC, jav.id DESC"
	case "watched_recent":
		// 历史视图：按最近一次播放时间倒序（jav_watch_log 每小时会写一条）。
		orderExpr = clause.Expr{
			SQL: "(SELECT MAX(wl.updated_at) FROM jav_watch_log wl WHERE wl.jav_id = jav.id) IS NULL, " +
				"(SELECT MAX(wl2.updated_at) FROM jav_watch_log wl2 WHERE wl2.jav_id = jav.id) DESC, jav.id DESC",
		}
		useExpr = true
	case "watched_asc", "play_count_asc":
		order = "jav.watched_ms ASC, jav.created_at ASC, jav.id ASC"
	case "release", "release_desc":
		order = "jav.release_unix IS NULL, jav.release_unix DESC, jav.code ASC, jav.id ASC"
	case "release_asc":
		order = "jav.release_unix IS NULL, jav.release_unix ASC, jav.code ASC, jav.id ASC"
	case "favorite_rating", "favorite_rating_desc":
		order = "jav.favorite_rating DESC, jav.created_at DESC, jav.id DESC"
	case "favorite_rating_asc":
		order = "jav.favorite_rating = 0 ASC, jav.favorite_rating ASC, jav.created_at DESC, jav.id DESC"
	case "orgasm":
		// 高潮榜：次数多的在前；同次数按 id 兜底，保证翻页顺序稳定。
		order = "jav.orgasm_count DESC, jav.id DESC"
	case "recent_asc":
		order = "jav.created_at ASC, jav.id ASC"
	case "random":
		if seed != nil && *seed > 0 {
			orderExpr = clause.Expr{
				SQL:  "stable_random_rank(jav.id, ?), jav.id",
				Vars: []any{*seed},
			}
			useExpr = true
		} else {
			order = "RANDOM()"
		}
	case "size", "size_desc", "file_size", "file_size_desc":
		orderExpr = clause.Expr{
			SQL: "(SELECT COALESCE(SUM(v.size), 0) FROM video_location vl JOIN video v ON v.id = vl.video_id WHERE vl.jav_id = jav.id) DESC, jav.id DESC",
		}
		useExpr = true
	case "size_asc", "file_size_asc":
		orderExpr = clause.Expr{
			SQL: "(SELECT COALESCE(SUM(v.size), 0) FROM video_location vl JOIN video v ON v.id = vl.video_id WHERE vl.jav_id = jav.id) ASC, jav.id ASC",
		}
		useExpr = true
	case "recent", "":
		// default order
	default:
		// ignore unknown values
	}
	query := filtered.
		Preload("Studio").
		Preload("Idols").
		Preload("Series").
		Limit(limit).
		Offset(offset)
	if useExpr {
		query = query.Order(clause.OrderBy{Expression: orderExpr})
	} else {
		query = query.Order(order)
	}
	if err := query.Find(&items).Error; err != nil {
		return nil, 0, fmt.Errorf("list jav: %w", err)
	}
	if err := store.attachJavLocationVideos(ctx, items, directoryIDs); err != nil {
		return nil, 0, err
	}
	if err := store.attachVisibleJavTags(ctx, items); err != nil {
		return nil, 0, err
	}
	if err := store.attachJavIdolWorkCounts(ctx, items); err != nil {
		return nil, 0, err
	}
	attachJavIdolAges(items)
	if err := store.attachJavFavoriteCounts(ctx, items); err != nil {
		return nil, 0, err
	}
	return items, total, nil
}

// ListJavPrefixes returns visible JAV code prefixes with studio, censor status, and work count.
func (store *Store) ListJavPrefixes(ctx context.Context, directoryIDs []int64) ([]JavPrefixSummary, error) {
	prefixExpr := javCodePrefixSQL("j.code")
	query := store.conn.WithContext(ctx).
		Table("jav j").
		Select(prefixExpr + " AS prefix, j.studio_id, COALESCE(js.name, '') AS studio_name, j.is_uncensored, COUNT(DISTINCT j.id) AS work_count, MIN(j.code) AS sample_code").
		Joins("JOIN video_location vl ON vl.jav_id = j.id").
		Joins("JOIN directory d ON d.id = vl.directory_id").
		Joins("LEFT JOIN jav_studio js ON js.id = j.studio_id").
		Where(prefixExpr + " <> ''").
		Where(activeDirectoryWhereSQL("d")).
		Group(prefixExpr + ", j.studio_id, js.name, j.is_uncensored").
		Order("work_count DESC, prefix ASC, studio_name ASC")
	query = applyDirectoryFilter(query, "vl", directoryIDs)

	var rows []JavPrefixSummary
	if err := query.Scan(&rows).Error; err != nil {
		return nil, fmt.Errorf("list jav prefixes: %w", err)
	}
	return rows, nil
}

func (store *Store) attachVisibleJavTags(ctx context.Context, items []models.Jav) error {
	if len(items) == 0 {
		return nil
	}
	ids := make([]int64, 0, len(items))
	indexByID := make(map[int64]int, len(items))
	for i, item := range items {
		if item.ID > 0 {
			ids = append(ids, item.ID)
			indexByID[item.ID] = i
		}
	}
	if len(ids) == 0 {
		return nil
	}

	type row struct {
		JavID    int64  `gorm:"column:jav_id"`
		ID       int64  `gorm:"column:id"`
		Name     string `gorm:"column:name"`
		Provider int    `gorm:"column:provider"`
		Color    string `gorm:"column:color"`
	}
	var rows []row
	if err := store.conn.WithContext(ctx).
		Table("jav_tag_map jtm").
		// 标签颜色看的是 isUserJavTag(provider===3)。合并后的标签本身是自定义标签，
		// 但它身上可能同时挂着刮削来源的映射；如果直接吐 jtm.provider，同一个标签
		// 会在不同作品上时绿时橙。这里按标签自身的 is_user 统一来源。
		Select("jtm.jav_id, jt.id, jt.name, COALESCE(jt.color, '') AS color, CASE WHEN COALESCE(jt.is_user, 0) = 1 THEN ? ELSE jtm.provider END AS provider", int(metadata.ProviderUser)).
		Joins("JOIN jav_tag jt ON jt.id = jtm.jav_tag_id").
		Where("jtm.jav_id IN ?", ids).
		Where("jtm.provider IN ?", visibleJavTagProviders()).
		Order("jtm.jav_id, jt.name, jtm.provider").
		Scan(&rows).Error; err != nil {
		return fmt.Errorf("load jav tags: %w", err)
	}
	seen := make(map[[2]int64]struct{}, len(rows))
	for _, r := range rows {
		key := [2]int64{r.JavID, r.ID}
		if _, dup := seen[key]; dup {
			continue
		}
		seen[key] = struct{}{}
		i, ok := indexByID[r.JavID]
		if !ok {
			continue
		}
		items[i].Tags = append(items[i].Tags, models.JavTag{
			ID:             r.ID,
			Name:           r.Name,
			SimplifiedName: util.SimplifyChineseName(r.Name),
			Provider:       r.Provider,
			Color:          r.Color,
		})
	}
	return nil
}

func (store *Store) attachJavLocationVideos(ctx context.Context, items []models.Jav, directoryIDs []int64) error {
	if len(items) == 0 {
		return nil
	}
	ids := make([]int64, 0, len(items))
	for _, item := range items {
		if item.ID > 0 {
			ids = append(ids, item.ID)
		}
	}
	if len(ids) == 0 {
		return nil
	}

	var locations []models.VideoLocation
	query := store.conn.WithContext(ctx).
		Model(&models.VideoLocation{}).
		Joins("JOIN directory ON directory.id = video_location.directory_id").
		Where("video_location.jav_id IN ?", ids).
		Where(activeDirectoryWhereSQL("directory")).
		Order("video_location.jav_id, video_location.id").
		Preload("DirectoryRef").
		Preload("Video").
		Preload("Video.Tags")
	query = applyDirectoryFilter(query, "video_location", directoryIDs)
	if err := query.
		Find(&locations).Error; err != nil {
		return fmt.Errorf("load jav video locations: %w", err)
	}

	byJavID := make(map[int64][]models.Video, len(ids))
	for _, loc := range locations {
		if loc.JavID == nil || *loc.JavID == 0 {
			continue
		}
		if loc.Video.ID == 0 {
			continue
		}
		video := videoFromLocation(loc)
		byJavID[*loc.JavID] = append(byJavID[*loc.JavID], video)
	}
	for i := range items {
		items[i].Videos = byJavID[items[i].ID]
		items[i].Is4K = javVideosContain4K(items[i].Videos)
	}
	return nil
}

// javVideosContain4K is true when any reachable file of the title is 4K.
func javVideosContain4K(videos []models.Video) bool {
	for _, video := range videos {
		if video.MediaInfo.Is4K() {
			return true
		}
	}
	return false
}

// ListJavsForDirectoryProcessing returns every JAV with an active video location
// in directoryID, including the metadata and locations needed by filesystem jobs.
func (store *Store) ListJavsForDirectoryProcessing(ctx context.Context, directoryID int64) ([]models.Jav, error) {
	if directoryID <= 0 {
		return nil, errors.New("directory id must be positive")
	}

	var items []models.Jav
	if err := store.conn.WithContext(ctx).
		Model(&models.Jav{}).
		Preload("Studio").
		Preload("Idols").
		Preload("Series").
		Where(`EXISTS (
			SELECT 1
			FROM video_location vl
			JOIN directory d ON d.id = vl.directory_id
			WHERE vl.jav_id = jav.id
				AND vl.directory_id = ?
				AND COALESCE(d.is_delete, 0) = 0
				AND COALESCE(d.missing, 0) = 0
		)`, directoryID).
		Order("jav.code, jav.id").
		Find(&items).Error; err != nil {
		return nil, fmt.Errorf("list JAVs for directory processing: %w", err)
	}
	if err := store.attachJavLocationVideos(ctx, items, []int64{directoryID}); err != nil {
		return nil, err
	}
	if err := store.attachVisibleJavTags(ctx, items); err != nil {
		return nil, err
	}
	if err := store.attachJavIdolWorkCounts(ctx, items); err != nil {
		return nil, err
	}
	return items, nil
}

// UpdateJav applies user edits to one JAV record.
func (store *Store) UpdateJav(ctx context.Context, javID int64, input JavUpdateInput, directoryIDs []int64) (*models.Jav, error) {
	if javID <= 0 {
		return nil, errors.New("jav id must be positive")
	}
	err := store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var javRec models.Jav
		if err := tx.Select("id", "studio_id", "title").Where("id = ?", javID).First(&javRec).Error; err != nil {
			return fmt.Errorf("find jav: %w", err)
		}

		updates := map[string]any{}
		if input.Title != nil {
			updates["title"] = strings.TrimSpace(*input.Title)
			if updates["title"] != javRec.Title {
				updates["zh_title"] = ""
			}
		}
		if input.ZhTitle != nil {
			updates["zh_title"] = strings.TrimSpace(*input.ZhTitle)
		}
		if input.ReleaseUnix != nil {
			releaseUnix := *input.ReleaseUnix
			if releaseUnix < 0 {
				releaseUnix = 0
			}
			updates["release_unix"] = releaseUnix
		}
		if input.DurationMin != nil {
			durationMin := *input.DurationMin
			if durationMin < 0 {
				durationMin = 0
			}
			updates["duration_min"] = durationMin
		}
		if input.FavoriteRating != nil {
			favoriteRating := *input.FavoriteRating
			if math.IsNaN(favoriteRating) || math.IsInf(favoriteRating, 0) ||
				favoriteRating < 0 || favoriteRating > 5 || favoriteRating*2 != math.Trunc(favoriteRating*2) {
				return errors.New("favorite rating must be 0 or between 0.5 and 5 in 0.5 increments")
			}
			updates["favorite_rating"] = favoriteRating
		}
		if input.CoverCropPosition != nil {
			position := *input.CoverCropPosition
			if math.IsNaN(position) || math.IsInf(position, 0) || position < 0 || position > 1 {
				return errors.New("cover crop position must be between 0 and 1")
			}
			updates["cover_crop_position"] = position
		}
		if input.IsUncensored != nil {
			updates["is_uncensored"] = *input.IsUncensored
		} else if input.ClearMovieType {
			updates["is_uncensored"] = nil
		}
		// Draft studio/series names are only ever created here, on save. A
		// cancelled edit never reaches UpdateJav, so nothing is left behind.
		if input.StudioID == nil && strings.TrimSpace(input.StudioName) != "" {
			studio, err := ensureStudioTx(tx, input.StudioName)
			if err != nil {
				return err
			}
			updates["studio_id"] = studio.ID
			javRec.StudioID = &studio.ID
		}
		if input.StudioID != nil {
			studioID := *input.StudioID
			if studioID <= 0 {
				updates["studio_id"] = nil
				javRec.StudioID = nil
			} else {
				var studio models.JavStudio
				if err := tx.Select("id").Where("id = ?", studioID).First(&studio).Error; err != nil {
					return fmt.Errorf("find jav studio: %w", err)
				}
				updates["studio_id"] = studio.ID
				javRec.StudioID = &studio.ID
			}
		}
		if input.SeriesID == nil && strings.TrimSpace(input.SeriesName) != "" {
			series, err := ensureSeriesWithStudioTx(tx, input.SeriesName, false, javRec.StudioID)
			if err != nil {
				return err
			}
			updates["series_id"] = series.ID
		}
		if input.SeriesID != nil {
			seriesID := *input.SeriesID
			if seriesID <= 0 {
				updates["series_id"] = nil
			} else {
				var series models.JavSeries
				if err := tx.Select("id").Where("id = ? AND is_english = ?", seriesID, false).First(&series).Error; err != nil {
					return fmt.Errorf("find jav series: %w", err)
				}
				updates["series_id"] = series.ID
			}
		}
		if len(updates) > 0 {
			if err := tx.Model(&models.Jav{}).Where("id = ?", javID).Updates(updates).Error; err != nil {
				return fmt.Errorf("update jav metadata: %w", err)
			}
		}
		if input.IdolIDs != nil {
			if err := replaceJavIdolsForGenderTx(tx, javID, *input.IdolIDs, models.ActorGenderFemale); err != nil {
				return err
			}
		}
		if input.ActorIDs != nil {
			if err := replaceJavIdolsForGenderTx(tx, javID, *input.ActorIDs, models.ActorGenderMale); err != nil {
				return err
			}
		}
		if input.UserTagIDs != nil {
			if err := replaceJavUserTagsTx(tx, []int64{javID}, *input.UserTagIDs); err != nil {
				return err
			}
		}
		if input.ScrapedTagIDs != nil {
			if err := replaceJavScrapedTagsTx(tx, javID, *input.ScrapedTagIDs); err != nil {
				return err
			}
		}
		// Draft names extend an explicit ID selection rather than replacing it.
		// They run after the ID blocks above so both sources end up merged.
		if len(input.IdolNames) > 0 {
			created, err := ensureJavIdolsTx(tx, input.IdolNames)
			if err != nil {
				return err
			}
			ids := make([]int64, 0, len(created))
			if input.IdolIDs != nil {
				ids = append(ids, (*input.IdolIDs)...)
			}
			for _, idol := range created {
				ids = append(ids, idol.ID)
			}
			if err := replaceJavIdolsForGenderTx(tx, javID, ids, models.ActorGenderFemale); err != nil {
				return err
			}
		}
		if len(input.UserTagNames) > 0 {
			ids, err := resolveJavEditTagIDsTx(tx, input.UserTagIDs, input.UserTagNames, metadata.ProviderUser)
			if err != nil {
				return err
			}
			if err := replaceJavUserTagsTx(tx, []int64{javID}, ids); err != nil {
				return err
			}
		}
		if len(input.ScrapedTagNames) > 0 {
			ids, err := resolveJavEditTagIDsTx(tx, input.ScrapedTagIDs, input.ScrapedTagNames, metadata.ProviderManualScrape)
			if err != nil {
				return err
			}
			if err := replaceJavScrapedTagsTx(tx, javID, ids); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return store.GetJav(ctx, javID, directoryIDs)
}

// ListJavTags returns JAV tags with the number of works for each tag.
// applyLtxlibTagQuietly 在入库后套用 ltxlib 收录结果；失败只记日志，不影响入库。
func (store *Store) applyLtxlibTagQuietly(ctx context.Context, javID int64, code string) {
	if _, err := store.ApplyLtxlibTagForJav(ctx, javID, code); err != nil {
		logging.Error("apply ltxlib tag for jav %d (%s) failed: %v", javID, code, err)
	}
}

func (store *Store) ListJavTags(ctx context.Context, directoryIDs []int64) ([]JavTagCount, error) {
	// 合并后的标签可能同时挂着刮削映射和手动映射，所以两类标签都按「全部可见来源」计数，
	// 否则把刮削标签并进自定义标签（或反过来）后数字会少算。
	countProviders := append(visibleScrapedJavTagProviders(), int(metadata.ProviderUser))
	scrapedTags, err := store.listJavTagsForProviders(ctx, directoryIDs, countProviders, int(metadata.ProviderJavBus))
	if err != nil {
		return nil, err
	}
	userTags, err := store.listJavTagsForProviders(ctx, directoryIDs, countProviders, int(metadata.ProviderUser))
	if err != nil {
		return nil, err
	}
	tags := append(scrapedTags, userTags...)
	for i := range tags {
		tags[i].SimplifiedName = util.SimplifyChineseName(tags[i].Name)
	}
	if err := store.attachJavTagAliases(ctx, tags); err != nil {
		logging.Error("%v", err)
	}
	return tags, nil
}

// javTagAliasMatchIDs lists the surviving tags whose merged-away spellings
// contain the folded needle, so a tag search can resolve them.
func (store *Store) javTagAliasMatchIDs(ctx context.Context, needle string) []int64 {
	key, ok := JavTagAliasKey(needle)
	if !ok {
		return nil
	}
	var aliases []models.JavTagAlias
	if err := store.conn.WithContext(ctx).Find(&aliases).Error; err != nil {
		return nil
	}
	ids := []int64{}
	for _, alias := range aliases {
		if alias.CanonicalTagID <= 0 {
			continue
		}
		if strings.Contains(alias.AliasNorm, key) {
			ids = append(ids, alias.CanonicalTagID)
		}
	}
	return ids
}

// attachJavTagAliases fills every tag row with its merged-away spellings, both
// as stored and simplified, for client-side tag search boxes.
func (store *Store) attachJavTagAliases(ctx context.Context, tags []JavTagCount) error {
	if len(tags) == 0 {
		return nil
	}
	var aliases []models.JavTagAlias
	if err := store.conn.WithContext(ctx).Find(&aliases).Error; err != nil {
		return fmt.Errorf("list jav tag aliases: %w", err)
	}
	byTag := make(map[int64][]string, len(aliases))
	for _, alias := range aliases {
		name := strings.TrimSpace(alias.Alias)
		if name == "" {
			continue
		}
		forms := []string{name}
		if simplified := strings.TrimSpace(util.SimplifyChineseName(name)); simplified != "" && simplified != name {
			forms = append(forms, simplified)
		}
		byTag[alias.CanonicalTagID] = append(byTag[alias.CanonicalTagID], forms...)
	}
	for i := range tags {
		extra := byTag[tags[i].ID]
		if len(extra) == 0 {
			continue
		}
		seen := map[string]bool{strings.ToLower(tags[i].Name): true}
		names := make([]string, 0, len(extra))
		for _, value := range extra {
			if seen[strings.ToLower(value)] {
				continue
			}
			seen[strings.ToLower(value)] = true
			names = append(names, value)
		}
		tags[i].Aliases = names
	}
	return nil
}

func (store *Store) listJavTagsForProviders(ctx context.Context, directoryIDs []int64, providers []int, outputProvider int) ([]JavTagCount, error) {
	if len(providers) == 0 {
		return nil, nil
	}
	var tags []JavTagCount
	// vl.id IS NOT NULL：没有文件位置的作品不能算进标签数量——LEFT JOIN 出来是 NULL 目录，
	// COALESCE 会把它当成“活跃”，于是标签显示 N 部、点进去一部都没有。
	activeLocationSQL := "vl.id IS NOT NULL AND " + activeDirectoryWhereSQL("d") + directoryFilterSQL("vl", directoryIDs)
	isUser := outputProvider == int(metadata.ProviderUser)
	tagMapJoin := "LEFT JOIN jav_tag_map jtm ON jtm.jav_tag_id = jt.id AND jtm.provider IN ?"
	query := store.conn.WithContext(ctx).
		Table("jav_tag jt").
		Select("jt.id, jt.name, jt.category_id, jtc.name AS category, jt.sort_order, COALESCE(jt.color, '') AS color, COALESCE(jt.is_user, 0) AS is_user, COALESCE(jt.is_favorite, 0) AS is_favorite, ? AS provider, COUNT(DISTINCT CASE WHEN "+activeLocationSQL+" THEN jtm.jav_id END) AS count", outputProvider).
		Joins(tagMapJoin, providers).
		Joins("LEFT JOIN jav_tag_category jtc ON jtc.id = jt.category_id").
		Joins("LEFT JOIN video_location vl ON vl.jav_id = jtm.jav_id").
		Joins("LEFT JOIN directory d ON d.id = vl.directory_id").
		Where("COALESCE(jt.is_user, 0) = ?", isUser)
	if !isUser {
		query = query.Where("jtm.jav_tag_id IS NOT NULL OR NOT EXISTS (SELECT 1 FROM jav_tag_map jtm_any WHERE jtm_any.jav_tag_id = jt.id)")
	}
	if err := query.
		Group("jt.id, jt.name, jt.category_id, jtc.name, jt.sort_order, jt.color, jt.is_user, jt.is_favorite").
		Order("jt.name").
		Scan(&tags).Error; err != nil {
		return nil, fmt.Errorf("list jav tags: %w", err)
	}
	return tags, nil
}

// ListJavTagFilterOptions returns every visible tag with counts scoped to the
// current JAV query (screen in v2.1.8 的「标签筛选」用)。jav.go 与上游冲突时
// 保留了本地版本，这里按本地 SQL 做了一份等价实现。
func (store *Store) ListJavTagFilterOptions(ctx context.Context, idolIDs, tagIDs []int64, search, prefix string, filters JavSearchFilters, seed *int64, limit int) ([]JavTagCount, error) {
	matched := store.buildJavFilter(ctx, uniqueInt64s(idolIDs), uniqueInt64s(tagIDs), strings.TrimSpace(search), normalizeJavCodePrefix(prefix), nil, filters).Select("jav.id")
	if seed != nil && *seed > 0 {
		if limit <= 0 {
			limit = 100
		}
		matched = matched.Order(clause.OrderBy{Expression: clause.Expr{SQL: "stable_random_rank(jav.id, ?), jav.id", Vars: []any{*seed}}}).Limit(limit)
	}
	countProviders := append(visibleScrapedJavTagProviders(), int(metadata.ProviderUser))
	scrapedTags, err := store.listJavTagsScopedForProviders(ctx, countProviders, int(metadata.ProviderJavBus), matched)
	if err != nil {
		return nil, err
	}
	userTags, err := store.listJavTagsScopedForProviders(ctx, countProviders, int(metadata.ProviderUser), matched)
	if err != nil {
		return nil, err
	}
	tags := append(scrapedTags, userTags...)
	for i := range tags {
		tags[i].SimplifiedName = util.SimplifyChineseName(tags[i].Name)
	}
	if err := store.attachJavTagAliases(ctx, tags); err != nil {
		logging.Error("%v", err)
	}
	return tags, nil
}

func (store *Store) listJavTagsScopedForProviders(ctx context.Context, providers []int, outputProvider int, matched *gorm.DB) ([]JavTagCount, error) {
	if len(providers) == 0 {
		return nil, nil
	}
	var tags []JavTagCount
	isUser := outputProvider == int(metadata.ProviderUser)
	query := store.conn.WithContext(ctx).
		Table("jav_tag jt").
		Select("jt.id, jt.name, jt.category_id, jtc.name AS category, jt.sort_order, COALESCE(jt.color, '') AS color, COALESCE(jt.is_user, 0) AS is_user, COALESCE(jt.is_favorite, 0) AS is_favorite, ? AS provider, COUNT(DISTINCT matched.id) AS count", outputProvider).
		Joins("LEFT JOIN jav_tag_map jtm ON jtm.jav_tag_id = jt.id AND jtm.provider IN ?", providers).
		Joins("LEFT JOIN jav_tag_category jtc ON jtc.id = jt.category_id").
		Joins("LEFT JOIN (?) matched ON matched.id = jtm.jav_id", matched).
		Where("COALESCE(jt.is_user, 0) = ?", isUser)
	if !isUser {
		query = query.Where("jtm.jav_tag_id IS NOT NULL OR NOT EXISTS (SELECT 1 FROM jav_tag_map jtm_any WHERE jtm_any.jav_tag_id = jt.id)")
	}
	if err := query.
		Group("jt.id, jt.name, jt.category_id, jtc.name, jt.sort_order, jt.color, jt.is_user, jt.is_favorite").
		Order("jt.name").
		Scan(&tags).Error; err != nil {
		return nil, fmt.Errorf("list jav tags scoped: %w", err)
	}
	return tags, nil
}

// ListJavTagCategories returns every manually or automatically created category.
func (store *Store) ListJavTagCategories(ctx context.Context) ([]models.JavTagCategory, error) {
	var categories []models.JavTagCategory
	if err := store.conn.WithContext(ctx).Order("sort_order, id").Find(&categories).Error; err != nil {
		return nil, fmt.Errorf("list jav tag categories: %w", err)
	}
	return categories, nil
}

// CreateJavTagCategory creates an empty category that tags can be moved into.
func (store *Store) CreateJavTagCategory(ctx context.Context, name string) (*models.JavTagCategory, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return nil, errors.New("category name cannot be empty")
	}
	category := models.JavTagCategory{Name: name}
	if err := store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var maxSortOrder int
		if err := tx.Model(&models.JavTagCategory{}).
			Select("COALESCE(MAX(sort_order), -1)").
			Scan(&maxSortOrder).Error; err != nil {
			return fmt.Errorf("find last jav tag category position: %w", err)
		}
		category.SortOrder = maxSortOrder + 1
		return tx.Create(&category).Error
	}); err != nil {
		return nil, fmt.Errorf("create jav tag category %q: %w", name, err)
	}
	return &category, nil
}

// SetJavTagColor stores an optional colour on one tag. Empty clears it.
func (store *Store) SetJavTagColor(ctx context.Context, tagID int64, color string) error {
	if tagID <= 0 {
		return errors.New("tag id is required")
	}
	color = strings.TrimSpace(color)
	if color != "" {
		normalized, ok := normalizeJavTagColor(color)
		if !ok {
			return fmt.Errorf("invalid tag colour %q", color)
		}
		color = normalized
	}
	if err := store.conn.WithContext(ctx).Model(&models.JavTag{}).
		Where("id = ?", tagID).
		Update("color", color).Error; err != nil {
		return fmt.Errorf("set jav tag colour: %w", err)
	}
	return nil
}

// SetJavTagColors applies one colour to several tags at once (multi-select).
func (store *Store) SetJavTagColors(ctx context.Context, ids []int64, color string) error {
	clean := uniqueInt64s(ids)
	if len(clean) == 0 {
		return errors.New("tag ids are required")
	}
	color = strings.TrimSpace(color)
	if color != "" {
		normalized, ok := normalizeJavTagColor(color)
		if !ok {
			return fmt.Errorf("invalid tag colour %q", color)
		}
		color = normalized
	}
	if err := store.conn.WithContext(ctx).Model(&models.JavTag{}).
		Where("id IN ?", clean).
		Update("color", color).Error; err != nil {
		return fmt.Errorf("set jav tag colours: %w", err)
	}
	return nil
}

// normalizeJavTagColor accepts #rgb / #rrggbb and returns the canonical #rrggbb.
func normalizeJavTagColor(value string) (string, bool) {
	value = strings.TrimPrefix(strings.TrimSpace(value), "#")
	switch len(value) {
	case 3:
		value = string([]byte{value[0], value[0], value[1], value[1], value[2], value[2]})
	case 6:
	default:
		return "", false
	}
	for _, r := range value {
		if !((r >= '0' && r <= '9') || (r >= 'a' && r <= 'f') || (r >= 'A' && r <= 'F')) {
			return "", false
		}
	}
	return "#" + strings.ToLower(value), true
}

// SetJavTagOrder stores the manual order of tags inside one category. Tags
// sharing a category are dragged around in the tag manager; the list is
// written as 1..N so a later drag always wins over stale values.
func (store *Store) SetJavTagOrder(ctx context.Context, ids []int64) error {
	if len(ids) == 0 {
		return errors.New("tag ids are required")
	}
	clean := uniqueInt64s(ids)
	return store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		for index, id := range clean {
			if id <= 0 {
				continue
			}
			if err := tx.Model(&models.JavTag{}).
				Where("id = ?", id).
				Update("sort_order", index+1).Error; err != nil {
				return fmt.Errorf("set jav tag order %d: %w", id, err)
			}
		}
		return nil
	})
}

// ReorderJavTagCategories saves the complete category order. ID 0 reserves a
// sortable position for the virtual default category without storing a row.
func (store *Store) ReorderJavTagCategories(ctx context.Context, ids []int64) error {
	if len(ids) == 0 {
		return errors.New("category ids are required")
	}
	seen := make(map[int64]struct{}, len(ids))
	for _, id := range ids {
		if id < 0 {
			return errors.New("category ids cannot be negative")
		}
		if _, exists := seen[id]; exists {
			return errors.New("category ids must be unique")
		}
		seen[id] = struct{}{}
	}
	if _, hasDefaultCategory := seen[0]; !hasDefaultCategory {
		return errors.New("category order must include the default category")
	}
	return store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var storedIDs []int64
		if err := tx.Model(&models.JavTagCategory{}).Pluck("id", &storedIDs).Error; err != nil {
			return fmt.Errorf("list jav tag categories for reorder: %w", err)
		}
		if len(storedIDs)+1 != len(ids) {
			return errors.New("category order must include every category")
		}
		stored := make(map[int64]struct{}, len(storedIDs))
		for _, id := range storedIDs {
			stored[id] = struct{}{}
		}
		for sortOrder, id := range ids {
			if id == 0 {
				continue
			}
			if _, exists := stored[id]; !exists {
				return fmt.Errorf("jav tag category %d not found", id)
			}
			if err := tx.Model(&models.JavTagCategory{}).
				Where("id = ?", id).
				Update("sort_order", sortOrder).Error; err != nil {
				return fmt.Errorf("update jav tag category %d position: %w", id, err)
			}
		}
		return nil
	})
}

// RenameJavTagCategory changes a category name without changing tag membership.
func (store *Store) RenameJavTagCategory(ctx context.Context, id int64, name string) error {
	name = strings.TrimSpace(name)
	if id <= 0 {
		return errors.New("category id must be positive")
	}
	if name == "" {
		return errors.New("category name cannot be empty")
	}
	result := store.conn.WithContext(ctx).
		Model(&models.JavTagCategory{}).
		Where("id = ?", id).
		Update("name", name)
	if result.Error != nil {
		return fmt.Errorf("rename jav tag category: %w", result.Error)
	}
	if result.RowsAffected == 0 {
		return gorm.ErrRecordNotFound
	}
	return nil
}

// DeleteJavTagCategory removes a category and leaves its tags uncategorized.
func (store *Store) DeleteJavTagCategory(ctx context.Context, id int64) error {
	if id <= 0 {
		return errors.New("category id must be positive")
	}
	return store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var categories []models.JavTagCategory
		if err := tx.Order("sort_order, id").Find(&categories).Error; err != nil {
			return fmt.Errorf("list jav tag categories for delete: %w", err)
		}
		categoryOrder := javTagCategoryOrderWithDefault(categories)
		found := false
		nextOrder := make([]int64, 0, len(categoryOrder)-1)
		for _, categoryID := range categoryOrder {
			if categoryID == id {
				found = true
				continue
			}
			nextOrder = append(nextOrder, categoryID)
		}
		if !found {
			return gorm.ErrRecordNotFound
		}
		if err := tx.Model(&models.JavTag{}).Where("category_id = ?", id).Update("category_id", nil).Error; err != nil {
			return fmt.Errorf("clear jav tag category: %w", err)
		}
		result := tx.Delete(&models.JavTagCategory{}, id)
		if result.Error != nil {
			return fmt.Errorf("delete jav tag category: %w", result.Error)
		}
		if result.RowsAffected == 0 {
			return gorm.ErrRecordNotFound
		}
		for sortOrder, categoryID := range nextOrder {
			if categoryID == 0 {
				continue
			}
			if err := tx.Model(&models.JavTagCategory{}).
				Where("id = ?", categoryID).
				Update("sort_order", sortOrder).Error; err != nil {
				return fmt.Errorf("normalize jav tag category %d position after delete: %w", categoryID, err)
			}
		}
		return nil
	})
}

func javTagCategoryOrderWithDefault(categories []models.JavTagCategory) []int64 {
	occupiedSortOrders := make(map[int]struct{}, len(categories))
	for _, category := range categories {
		if category.SortOrder >= 0 {
			occupiedSortOrders[category.SortOrder] = struct{}{}
		}
	}
	defaultSortOrder := 0
	for {
		if _, occupied := occupiedSortOrders[defaultSortOrder]; !occupied {
			break
		}
		defaultSortOrder++
	}

	type orderedCategory struct {
		id        int64
		sortOrder int
	}
	ordered := make([]orderedCategory, 0, len(categories)+1)
	for _, category := range categories {
		ordered = append(ordered, orderedCategory{id: category.ID, sortOrder: category.SortOrder})
	}
	ordered = append(ordered, orderedCategory{id: 0, sortOrder: defaultSortOrder})
	sort.SliceStable(ordered, func(i, j int) bool {
		if ordered[i].sortOrder != ordered[j].sortOrder {
			return ordered[i].sortOrder < ordered[j].sortOrder
		}
		return ordered[i].id < ordered[j].id
	})

	ids := make([]int64, 0, len(ordered))
	for _, category := range ordered {
		ids = append(ids, category.id)
	}
	return ids
}

// AssignJavTagsCategory moves multiple tags into one category. A nil category
// leaves the selected tags uncategorized.
func (store *Store) AssignJavTagsCategory(ctx context.Context, tagIDs []int64, categoryID *int64) error {
	cleanTagIDs := uniqueInt64s(tagIDs)
	if len(cleanTagIDs) == 0 {
		return errors.New("tag ids are required")
	}
	if categoryID != nil {
		if *categoryID <= 0 {
			return errors.New("category id must be positive")
		}
		var count int64
		if err := store.conn.WithContext(ctx).Model(&models.JavTagCategory{}).Where("id = ?", *categoryID).Count(&count).Error; err != nil {
			return fmt.Errorf("find jav tag category: %w", err)
		}
		if count == 0 {
			return gorm.ErrRecordNotFound
		}
	}
	if err := store.conn.WithContext(ctx).
		Model(&models.JavTag{}).
		Where("id IN ?", cleanTagIDs).
		Update("category_id", categoryID).Error; err != nil {
		return fmt.Errorf("assign jav tag category: %w", err)
	}
	return nil
}

// OrganizeJavTagCategories applies the category map fetched from JavBus to
// matching JAV tags while preserving manual categories on unmatched tags.
func (store *Store) OrganizeJavTagCategories(ctx context.Context, genres []metadata.GenreCategory) (*JavTagOrganizeResult, error) {
	exactCategoryNames := make(map[string]string, len(genres))
	normalizedCategoryNames := make(map[string]string, len(genres))
	remoteNames := make(map[string]struct{}, len(genres))
	categoryNames := make(map[string]struct{})
	categoryNameOrder := make([]string, 0)
	for _, genre := range genres {
		name := strings.TrimSpace(genre.Name)
		category := util.SimplifyChineseName(genre.Category)
		if name == "" || category == "" {
			continue
		}
		if _, exists := exactCategoryNames[name]; !exists {
			exactCategoryNames[name] = category
		}
		normalizedName := normalizeJavTagCategoryName(name)
		if _, exists := normalizedCategoryNames[normalizedName]; normalizedName != "" && !exists {
			normalizedCategoryNames[normalizedName] = category
		}
		remoteNames[name] = struct{}{}
		if _, exists := categoryNames[category]; !exists {
			categoryNames[category] = struct{}{}
			categoryNameOrder = append(categoryNameOrder, category)
		}
	}
	if len(exactCategoryNames) == 0 {
		return nil, errors.New("javbus category map is empty")
	}

	result := &JavTagOrganizeResult{RemoteTagCount: len(remoteNames)}
	err := store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var storedCategories []models.JavTagCategory
		if err := tx.Where("name IN ?", categoryNameOrder).Find(&storedCategories).Error; err != nil {
			return fmt.Errorf("load jav tag categories: %w", err)
		}
		categoryIDs := make(map[string]int64, len(storedCategories))
		for _, category := range storedCategories {
			categoryIDs[category.Name] = category.ID
		}
		var maxSortOrder int
		if err := tx.Model(&models.JavTagCategory{}).
			Select("COALESCE(MAX(sort_order), -1)").
			Scan(&maxSortOrder).Error; err != nil {
			return fmt.Errorf("find last jav tag category position: %w", err)
		}
		for _, name := range categoryNameOrder {
			if _, exists := categoryIDs[name]; exists {
				continue
			}
			maxSortOrder++
			category := models.JavTagCategory{Name: name, SortOrder: maxSortOrder}
			if err := tx.Create(&category).Error; err != nil {
				return fmt.Errorf("create jav tag category %q: %w", name, err)
			}
			categoryIDs[name] = category.ID
		}

		var tags []models.JavTag
		if err := tx.Order("id").Find(&tags).Error; err != nil {
			return fmt.Errorf("list jav tags for category organization: %w", err)
		}

		// 1) 先把只是简繁写法不同的标签合并成一个简体标签，
		//    否则「單體作品 / 单体作品」会各占一个分类位置。
		mergedTags, mergedCount, err := mergeSimplifiedJavTagsTx(tx, tags)
		if err != nil {
			return err
		}
		tags = mergedTags
		result.MergedTagCount = mergedCount

		// 2) 锁定的分类整个跳过，里面的标签保持手动归属。
		var lockedIDs []int64
		if err := tx.Model(&models.JavTagCategory{}).Where("locked = ?", true).Pluck("id", &lockedIDs).Error; err != nil {
			return fmt.Errorf("load locked jav tag categories: %w", err)
		}
		locked := make(map[int64]bool, len(lockedIDs))
		for _, id := range lockedIDs {
			locked[id] = true
		}

		// 3) 远程题材名可能是被合并掉的老写法（パンティストッキング → パンスト），
		//    通过别名表落到它并入的那个标签上。
		var aliases []models.JavTagAlias
		if err := tx.Find(&aliases).Error; err != nil {
			return fmt.Errorf("load jav tag aliases: %w", err)
		}
		aliasTarget := make(map[string]int64, len(aliases))
		for _, alias := range aliases {
			if alias.AliasNorm != "" {
				aliasTarget[alias.AliasNorm] = alias.CanonicalTagID
			}
		}

		tagIDByExact := make(map[string]int64, len(tags))
		tagIDByNorm := make(map[string]int64, len(tags))
		for _, tag := range tags {
			tagIDByExact[strings.TrimSpace(tag.Name)] = tag.ID
			if key := normalizeJavTagCategoryName(tag.Name); key != "" {
				tagIDByNorm[key] = tag.ID
			}
		}

		remoteCategoryByTag := make(map[int64]string, len(tags))
		for _, genre := range genres {
			name := strings.TrimSpace(genre.Name)
			category := util.SimplifyChineseName(genre.Category)
			if name == "" || category == "" {
				continue
			}
			if id, ok := tagIDByExact[name]; ok {
				remoteCategoryByTag[id] = category
				continue
			}
			if id, ok := tagIDByNorm[normalizeJavTagCategoryName(name)]; ok {
				remoteCategoryByTag[id] = category
				continue
			}
			if key, ok := JavTagAliasKey(name); ok {
				if id, hit := aliasTarget[key]; hit {
					remoteCategoryByTag[id] = category
				}
			}
		}

		for _, tag := range tags {
			categoryName, matched := remoteCategoryByTag[tag.ID]
			if !matched {
				result.UnmatchedTagCount++
				continue
			}
			if tag.CategoryID != nil && locked[*tag.CategoryID] {
				result.LockedTagCount++
				continue
			}
			result.MatchedTagCount++
			id := categoryIDs[categoryName]
			categoryID := &id
			if equalOptionalInt64(tag.CategoryID, categoryID) {
				continue
			}
			if err := tx.Model(&models.JavTag{}).Where("id = ?", tag.ID).Update("category_id", categoryID).Error; err != nil {
				return fmt.Errorf("update jav tag %d category: %w", tag.ID, err)
			}
			result.UpdatedTagCount++
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return result, nil
}

// mergeSimplifiedJavTagsTx 把「只是简繁写法不同」的标签并成一个，并统一用简体名。
// 返回合并后的标签列表和合并掉的标签数量。
func mergeSimplifiedJavTagsTx(tx *gorm.DB, tags []models.JavTag) ([]models.JavTag, int, error) {
	groups := make(map[string][]models.JavTag, len(tags))
	order := make([]string, 0, len(tags))
	for _, tag := range tags {
		key := strings.TrimSpace(util.SimplifyChineseName(tag.Name))
		if key == "" {
			continue
		}
		if _, exists := groups[key]; !exists {
			order = append(order, key)
		}
		groups[key] = append(groups[key], tag)
	}

	removed := make(map[int64]bool)
	mergedCount := 0
	for _, key := range order {
		list := groups[key]
		if len(list) < 2 {
			continue
		}
		survivor := list[0]
		for _, candidate := range list[1:] {
			if candidate.IsUser && !survivor.IsUser {
				survivor = candidate
			}
		}
		for _, tag := range list {
			if tag.ID == survivor.ID {
				continue
			}
			if err := mergeJavTagRowsTx(tx, survivor.ID, tag.ID); err != nil {
				return nil, 0, err
			}
			removed[tag.ID] = true
			mergedCount++
		}
		if survivor.Name != key {
			if err := tx.Model(&models.JavTag{}).Where("id = ?", survivor.ID).Update("name", key).Error; err != nil {
				return nil, 0, fmt.Errorf("rename jav tag %d to simplified name: %w", survivor.ID, err)
			}
		}
	}
	if mergedCount == 0 {
		return tags, 0, nil
	}
	out := make([]models.JavTag, 0, len(tags))
	for _, tag := range tags {
		if removed[tag.ID] {
			continue
		}
		if key := strings.TrimSpace(util.SimplifyChineseName(tag.Name)); key != "" {
			tag.Name = key
		}
		out = append(out, tag)
	}
	return out, mergedCount, nil
}

// mergeJavTagRowsTx 把 source 标签并进 target：映射搬过去（同作品同来源去重）、
// 源名字记成别名、源已有的别名改指目标，最后删掉源标签。
func mergeJavTagRowsTx(tx *gorm.DB, targetID, sourceID int64) error {
	var source models.JavTag
	if err := tx.First(&source, sourceID).Error; err != nil {
		return fmt.Errorf("load source jav tag %d: %w", sourceID, err)
	}
	if key, ok := JavTagAliasKey(source.Name); ok {
		var existing models.JavTagAlias
		err := tx.Where("alias_norm = ?", key).First(&existing).Error
		switch {
		case errors.Is(err, gorm.ErrRecordNotFound):
			if err := tx.Create(&models.JavTagAlias{Alias: source.Name, AliasNorm: key, CanonicalTagID: targetID}).Error; err != nil {
				return fmt.Errorf("create jav tag alias %q: %w", source.Name, err)
			}
		case err != nil:
			return fmt.Errorf("find jav tag alias %q: %w", source.Name, err)
		default:
			if existing.CanonicalTagID != targetID {
				if err := tx.Model(&models.JavTagAlias{}).Where("id = ?", existing.ID).Update("canonical_tag_id", targetID).Error; err != nil {
					return fmt.Errorf("retarget jav tag alias %q: %w", source.Name, err)
				}
			}
		}
	}

	var rows []models.JavTagMap
	if err := tx.Where("jav_tag_id = ?", sourceID).Find(&rows).Error; err != nil {
		return fmt.Errorf("load mappings of jav tag %d: %w", sourceID, err)
	}
	for _, row := range rows {
		var dup int64
		if err := tx.Model(&models.JavTagMap{}).
			Where("jav_tag_id = ? AND jav_id = ? AND provider = ?", targetID, row.JavID, row.Provider).
			Count(&dup).Error; err != nil {
			return fmt.Errorf("check jav tag mapping: %w", err)
		}
		if dup > 0 {
			continue
		}
		if err := tx.Create(&models.JavTagMap{JavID: row.JavID, JavTagID: targetID, Provider: row.Provider, CreatedAt: row.CreatedAt}).Error; err != nil {
			return fmt.Errorf("move jav tag mapping: %w", err)
		}
	}
	if err := tx.Where("jav_tag_id = ?", sourceID).Delete(&models.JavTagMap{}).Error; err != nil {
		return fmt.Errorf("delete source jav tag mappings: %w", err)
	}
	if err := tx.Where("canonical_tag_id = ?", sourceID).Model(&models.JavTagAlias{}).
		Update("canonical_tag_id", targetID).Error; err != nil {
		return fmt.Errorf("retarget jav tag aliases: %w", err)
	}
	if err := tx.Delete(&models.JavTag{}, sourceID).Error; err != nil {
		return fmt.Errorf("delete source jav tag %d: %w", sourceID, err)
	}
	return nil
}

// SetJavTagCategoryLocked 控制某个分类是否参与「自动整理分类」。
func (store *Store) SetJavTagCategoryLocked(ctx context.Context, categoryID int64, locked bool) error {
	if categoryID <= 0 {
		return errors.New("category id is required")
	}
	if err := store.conn.WithContext(ctx).Model(&models.JavTagCategory{}).
		Where("id = ?", categoryID).
		Update("locked", locked).Error; err != nil {
		return fmt.Errorf("set jav tag category locked: %w", err)
	}
	return nil
}

func equalOptionalInt64(a, b *int64) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return *a == *b
}

func normalizeJavTagCategoryName(name string) string {
	return strings.ToLower(util.SimplifyChineseName(strings.TrimSpace(name)))
}

func visibleScrapedJavTagProviders() []int {
	// Every provider that can supply genres has to be listed here: a tag written
	// under a provider that is missing from this set is stored but never shown,
	// which looks exactly like a failed save (mgstage was the case).
	return []int{
		int(metadata.ProviderDMM),
		int(metadata.ProviderJavBus),
		int(metadata.ProviderJavDB),
		int(metadata.ProviderJavDBAPI),
		int(metadata.ProviderAvmoo),
		int(metadata.ProviderAvsox),
		int(metadata.ProviderJavMenu),
		int(metadata.ProviderMgstage),
		int(metadata.ProviderJav321),
		int(metadata.ProviderFreeJavBT),
		int(metadata.ProviderCaribbeancom),
		int(metadata.ProviderAirAV),
		int(metadata.ProviderR18Dev),
		int(metadata.ProviderManualScrape),
	}
}

func visibleJavTagProviders() []int {
	providers := visibleScrapedJavTagProviders()
	providers = append(providers, int(metadata.ProviderUser))
	return providers
}

// CreateJavTag creates a user-defined JAV tag.
func (store *Store) CreateJavTag(ctx context.Context, name string) (*models.JavTag, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return nil, errors.New("tag name cannot be empty")
	}

	// 别名命中：这个写法已经归属某个标签，直接返回那个标签，避免又建一个重复的。
	if aliased, ok, aliasErr := store.ResolveJavTagAlias(ctx, name); aliasErr != nil {
		return nil, aliasErr
	} else if ok {
		aliased.Provider = int(metadata.ProviderUser)
		return aliased, nil
	}

	var tag models.JavTag
	err := store.conn.WithContext(ctx).Where("name = ? AND is_user = ?", name, true).First(&tag).Error
	if err == nil {
		tag.Provider = int(metadata.ProviderUser)
		return &tag, nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, fmt.Errorf("find jav tag %q: %w", name, err)
	}
	// 同名刮削标签：不另建重复标签，直接把它转为自定义标签，
	// 原先挂在它上面的作品继续保留（用户要能看到哪些作品有这个标签）。
	var scraped models.JavTag
	if err := store.conn.WithContext(ctx).Where("name = ? AND is_user = ?", name, false).First(&scraped).Error; err == nil {
		if err := store.conn.WithContext(ctx).Model(&models.JavTag{}).
			Where("id = ?", scraped.ID).Update("is_user", true).Error; err != nil {
			return nil, fmt.Errorf("promote scraped jav tag %q: %w", name, err)
		}
		scraped.IsUser = true
		scraped.Provider = int(metadata.ProviderUser)
		return &scraped, nil
	} else if !errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, fmt.Errorf("find scraped jav tag %q: %w", name, err)
	}
	tag = models.JavTag{Name: name, IsUser: true}
	if err := store.conn.WithContext(ctx).Create(&tag).Error; err != nil {
		return nil, fmt.Errorf("create jav tag %q: %w", name, err)
	}
	tag.Provider = int(metadata.ProviderUser)
	return &tag, nil
}

// CreateJavScrapedTag creates or returns a manually entered scraped JAV tag.
func (store *Store) CreateJavScrapedTag(ctx context.Context, name string) (*models.JavTag, error) {
	names, err := normalizeScrapedJavTagNames([]string{name})
	if err != nil {
		return nil, err
	}
	if len(names) == 0 {
		return nil, errors.New("tag name cannot be empty")
	}
	// Registered alias wins: 「パンティストッキング」 resolves to 「パンスト」.
	if aliased, ok, aliasErr := store.ResolveJavTagAlias(ctx, names[0]); aliasErr != nil {
		return nil, aliasErr
	} else if ok {
		aliased.Provider = int(metadata.ProviderManualScrape)
		return aliased, nil
	}

	tag := models.JavTag{Name: names[0], IsUser: false}
	if err := store.conn.WithContext(ctx).
		Where("name = ? AND is_user = ?", tag.Name, false).
		FirstOrCreate(&tag).Error; err != nil {
		return nil, fmt.Errorf("create scraped jav tag %q: %w", tag.Name, err)
	}
	tag.Provider = int(metadata.ProviderManualScrape)
	return &tag, nil
}

// CreateJavIdol creates a female actor or returns the existing female actor
// matching the name or an alias. It can never create a male actor.
func (store *Store) CreateJavIdol(ctx context.Context, name string) (*models.JavIdol, error) {
	return store.createJavIdolWithGender(ctx, name, models.ActorGenderFemale)
}

// CreateJavActor creates a male actor. Male actors are strictly manual: the
// scrape/enrichment pipeline only ever calls CreateJavIdol / findOrCreate...Tx
// with the female default.
func (store *Store) CreateJavActor(ctx context.Context, name string) (*models.JavIdol, error) {
	return store.createJavIdolWithGender(ctx, name, models.ActorGenderMale)
}

func (store *Store) createJavIdolWithGender(ctx context.Context, name, gender string) (*models.JavIdol, error) {
	if !models.IsValidActorGender(gender) {
		return nil, fmt.Errorf("invalid actor gender %q", gender)
	}
	var idol models.JavIdol
	if err := store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		resolved, err := findOrCreateJavIdolByNameOrAliasWithGenderTx(tx, name, gender)
		if err != nil {
			return err
		}
		idol = resolved
		return nil
	}); err != nil {
		return nil, fmt.Errorf("create jav actor %q: %w", strings.TrimSpace(name), err)
	}
	return &idol, nil
}

// DeleteJavIdol removes a manually managed actor and every dependent row in one
// transaction so no orphan associations, aliases or favourite entries remain.
// expectedGender is optional; when set, deleting an actor of the other gender
// is rejected (used by the gender-specific endpoints).
func (store *Store) DeleteJavIdol(ctx context.Context, idolID int64, expectedGender string) error {
	if idolID <= 0 {
		return errors.New("actor id must be positive")
	}
	return store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var actor models.JavIdol
		if err := tx.Select("id", "gender").Where("id = ?", idolID).First(&actor).Error; err != nil {
			return fmt.Errorf("find jav actor: %w", err)
		}
		if expectedGender != "" && actor.Gender != expectedGender {
			return fmt.Errorf("actor %d belongs to gender %q, not %q", idolID, actor.Gender, expectedGender)
		}
		if err := tx.Where("jav_idol_id = ?", idolID).Delete(&models.JavIdolAlias{}).Error; err != nil {
			return fmt.Errorf("delete jav actor aliases: %w", err)
		}
		if err := tx.Where("jav_idol_id = ?", idolID).Delete(&models.JavIdolMap{}).Error; err != nil {
			return fmt.Errorf("delete jav actor maps: %w", err)
		}
		if err := tx.
			Where("entity_type = ? AND entity_id = ?", JavFavoriteEntityIdol, idolID).
			Delete(&models.JavFavoriteMap{}).Error; err != nil {
			return fmt.Errorf("delete jav actor favourites: %w", err)
		}
		if err := tx.Where("id = ?", idolID).Delete(&models.JavIdol{}).Error; err != nil {
			return fmt.Errorf("delete jav actor: %w", err)
		}
		return nil
	})
}

// RenameJavTag renames a JAV tag.
func (store *Store) RenameJavTag(ctx context.Context, id int64, newName string) error {
	newName = strings.TrimSpace(newName)
	if id == 0 {
		return errors.New("tag id cannot be zero")
	}
	if newName == "" {
		return errors.New("tag name cannot be empty")
	}

	var tag models.JavTag
	if err := store.conn.WithContext(ctx).First(&tag, id).Error; err != nil {
		return fmt.Errorf("find jav tag: %w", err)
	}
	if err := store.conn.WithContext(ctx).
		Model(&models.JavTag{}).
		Where("id = ?", id).
		Updates(map[string]any{"name": newName, "category_id": nil}).Error; err != nil {
		return fmt.Errorf("rename jav tag: %w", err)
	}
	return nil
}

// DeleteJavTag removes a JAV tag and detaches it from all providers and associated entries.
func (store *Store) DeleteJavTag(ctx context.Context, id int64) error {
	if id == 0 {
		return errors.New("tag id cannot be zero")
	}

	var tag models.JavTag
	if err := store.conn.WithContext(ctx).First(&tag, id).Error; err != nil {
		return fmt.Errorf("find jav tag: %w", err)
	}
	return store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("jav_tag_id = ?", id).Delete(&models.JavTagMap{}).Error; err != nil {
			return fmt.Errorf("delete jav tag relations: %w", err)
		}
		if err := deleteJavTagIfUnusedTx(tx, id); err != nil {
			return err
		}
		return nil
	})
}

// DeleteJavTags removes multiple user-created JAV tags and detaches them.
func (store *Store) DeleteJavTags(ctx context.Context, ids []int64) error {
	cleanIDs := uniqueInt64s(ids)
	if len(cleanIDs) == 0 {
		return nil
	}

	var count int64
	if err := store.conn.WithContext(ctx).
		Table("jav_tag jt").
		Where("jt.id IN ?", cleanIDs).
		Where("COALESCE(jt.is_user, 0) = ?", true).
		Count(&count).Error; err != nil {
		return fmt.Errorf("find jav tags: %w", err)
	}
	if count != int64(len(cleanIDs)) {
		return errors.New("tag is not user-defined")
	}

	return store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("jav_tag_id IN ? AND provider = ?", cleanIDs, int(metadata.ProviderUser)).Delete(&models.JavTagMap{}).Error; err != nil {
			return fmt.Errorf("delete jav tag relations: %w", err)
		}
		for _, id := range cleanIDs {
			if err := deleteJavTagIfUnusedTx(tx, id); err != nil {
				return err
			}
		}
		return nil
	})
}

// AddJavTagToJavs associates a user-created tag with JAV entries.
func (store *Store) AddJavTagToJavs(ctx context.Context, tagID int64, javIDs []int64) error {
	if tagID == 0 || len(javIDs) == 0 {
		return nil
	}
	cleanIDs := uniqueInt64s(javIDs)
	if len(cleanIDs) == 0 {
		return nil
	}

	return store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var tag models.JavTag
		if err := tx.First(&tag, tagID).Error; err != nil {
			return fmt.Errorf("find jav tag: %w", err)
		}
		if !tag.IsUser {
			return errors.New("tag is not user-defined")
		}

		now := time.Now()
		rows := make([]models.JavTagMap, 0, len(cleanIDs))
		for _, javID := range cleanIDs {
			rows = append(rows, models.JavTagMap{JavID: javID, JavTagID: tagID, Provider: int(metadata.ProviderUser), CreatedAt: now})
		}
		if len(rows) == 0 {
			return nil
		}
		if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&rows).Error; err != nil {
			return fmt.Errorf("insert jav tag map: %w", err)
		}
		return nil
	})
}

// RemoveJavTagFromJavs detaches a user-created tag from JAV entries.
func (store *Store) RemoveJavTagFromJavs(ctx context.Context, tagID int64, javIDs []int64) error {
	if tagID == 0 || len(javIDs) == 0 {
		return nil
	}
	cleanIDs := uniqueInt64s(javIDs)
	if len(cleanIDs) == 0 {
		return nil
	}

	var tag models.JavTag
	if err := store.conn.WithContext(ctx).First(&tag, tagID).Error; err != nil {
		return fmt.Errorf("find jav tag: %w", err)
	}
	if !tag.IsUser {
		return errors.New("tag is not user-defined")
	}

	if err := store.conn.WithContext(ctx).
		Where("jav_id IN ? AND jav_tag_id = ? AND provider = ?", cleanIDs, tagID, int(metadata.ProviderUser)).
		Delete(&models.JavTagMap{}).Error; err != nil {
		return fmt.Errorf("delete jav tag map: %w", err)
	}
	return nil
}

// ReplaceJavUserTags replaces user-defined tags for the given JAV entries.
func (store *Store) ReplaceJavUserTags(ctx context.Context, javIDs, tagIDs []int64) error {
	return store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		return replaceJavUserTagsTx(tx, javIDs, tagIDs)
	})
}

// replaceJavUserTagsTx sets the complete set of user tags on the given titles.
func replaceJavUserTagsTx(tx *gorm.DB, javIDs, tagIDs []int64) error {
	cleanJavIDs := uniqueInt64s(javIDs)
	if len(cleanJavIDs) == 0 {
		return nil
	}
	cleanTagIDs := uniqueInt64s(tagIDs)

	if len(cleanTagIDs) > 0 {
		var count int64
		if err := tx.
			Model(&models.JavTag{}).
			Where("id IN ?", cleanTagIDs).
			Where("is_user = ?", true).
			Count(&count).Error; err != nil {
			return fmt.Errorf("find jav tags: %w", err)
		}
		if count != int64(len(cleanTagIDs)) {
			return errors.New("invalid tag_id")
		}
	}

	// 用户创建的标签一律按用户标签管理（列表查询也是这么归一 provider 的），
	// 哪怕当初是刮削时按名字挂上去的：只删 provider=user 的映射会让这类标签
	// 在自定义标签弹窗里取消勾选后仍然回来。
	if err := tx.
		Where(
			"jav_id IN ? AND (provider = ? OR jav_tag_id IN (SELECT id FROM jav_tag WHERE COALESCE(is_user, 0) = 1))",
			cleanJavIDs,
			int(metadata.ProviderUser),
		).
		Delete(&models.JavTagMap{}).Error; err != nil {
		return fmt.Errorf("delete jav tag map: %w", err)
	}
	if len(cleanTagIDs) == 0 {
		return nil
	}
	now := time.Now()
	rows := make([]models.JavTagMap, 0, len(cleanJavIDs)*len(cleanTagIDs))
	for _, javID := range cleanJavIDs {
		for _, tagID := range cleanTagIDs {
			rows = append(rows, models.JavTagMap{JavID: javID, JavTagID: tagID, Provider: int(metadata.ProviderUser), CreatedAt: now})
		}
	}
	if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&rows).Error; err != nil {
		return fmt.Errorf("insert jav tag map: %w", err)
	}
	return nil
}

// JavMatchesFilter checks one edited record against the list's visibility and filters.
func (store *Store) JavMatchesFilter(ctx context.Context, id int64, idolIDs, tagIDs []int64, search, prefix string, filters JavSearchFilters) (bool, error) {
	query := store.buildJavFilter(ctx, uniqueInt64s(idolIDs), uniqueInt64s(tagIDs), strings.TrimSpace(search), normalizeJavCodePrefix(prefix), nil, filters)
	var ids []int64
	if err := query.Where("jav.id = ?", id).Pluck("jav.id", &ids).Error; err != nil {
		return false, fmt.Errorf("check jav filter: %w", err)
	}
	return len(ids) > 0, nil
}

func (store *Store) visibleJavLocations(ctx context.Context, directoryIDs []int64) *gorm.DB {
	locations := store.conn.WithContext(ctx).
		Table("video_location vl").
		Joins("JOIN directory d ON d.id = vl.directory_id").
		Where("vl.jav_id = jav.id").
		Where(activeDirectoryWhereSQL("d"))
	return applyDirectoryFilter(locations, "vl", directoryIDs)
}

func (store *Store) buildJavFilter(ctx context.Context, idolIDs []int64, tagIDs []int64, search, prefix string, directoryIDs []int64, filters JavSearchFilters) *gorm.DB {
	q := store.conn.WithContext(ctx).Model(&models.Jav{})
	visibleTagProviders := visibleJavTagProviders()
	// Only include JAV entries that have at least one active file location.
	validLocation := store.conn.WithContext(ctx).
		Table("video_location vl").
		Select("1").
		Joins("JOIN directory d ON d.id = vl.directory_id").
		Where("vl.jav_id = jav.id").
		Where(activeDirectoryWhereSQL("d"))
	validLocation = applyDirectoryFilter(validLocation, "vl", directoryIDs)
	q = q.Where("EXISTS (?)", validLocation)
	if search != "" {
		like := fmt.Sprintf("%%%s%%", search)
		q = q.Where("code LIKE ? OR title LIKE ? OR zh_title LIKE ?", like, like, like)
	}
	if filters.StudioID == 0 {
		q = q.Where("studio_id IS NULL")
	} else if filters.StudioID > 0 {
		q = q.Where("studio_id = ?", filters.StudioID)
	}
	if prefix != "" {
		q = q.Where(javCodePrefixSQL("code")+" = ?", prefix)
	}
	if filters.SeriesID > 0 {
		q = q.Where("series_id = ?", filters.SeriesID)
	}
	if filters.FavoriteGroupID > 0 {
		q = q.Joins("JOIN jav_favorite_map jfm_filter ON jfm_filter.entity_id = jav.id AND jfm_filter.entity_type = ? AND jfm_filter.jav_favorite_group_id = ?", JavFavoriteEntityJav, filters.FavoriteGroupID)
	}
	if filters.FavoriteRatingMin != nil {
		q = q.Where("jav.favorite_rating >= ?", *filters.FavoriteRatingMin)
	}
	if filters.FavoriteRatingMax != nil {
		q = q.Where("jav.favorite_rating <= ?", *filters.FavoriteRatingMax)
	}
	if len(filters.FavoriteRatings) > 0 {
		q = q.Where("jav.favorite_rating IN ?", filters.FavoriteRatings)
	}
	if filters.OrgasmMin != nil {
		q = q.Where("jav.orgasm_count >= ?", *filters.OrgasmMin)
	}
	if filters.FavoriteOnly {
		q = q.Where("EXISTS (SELECT 1 FROM jav_favorite_map jfm_only WHERE jfm_only.entity_type = ? AND jfm_only.entity_id = jav.id)", JavFavoriteEntityJav)
	}
	if filters.FavoriteExclude {
		q = q.Where("NOT EXISTS (SELECT 1 FROM jav_favorite_map jfm_excl WHERE jfm_excl.entity_type = ? AND jfm_excl.entity_id = jav.id)", JavFavoriteEntityJav)
	}
	if filters.FavoriteActress {
		q = q.Where("EXISTS (SELECT 1 FROM jav_idol_map fav_m JOIN jav_idol fav_i ON fav_i.id = fav_m.jav_idol_id WHERE fav_m.jav_id = jav.id AND fav_i.gender = ? AND fav_m.jav_idol_id IN (SELECT fav_entity.entity_id FROM jav_favorite_map fav_entity WHERE fav_entity.entity_type = ?))", models.ActorGenderFemale, JavFavoriteEntityIdol)
	}
	if filters.FavoriteActressExclude {
		q = q.Where("NOT EXISTS (SELECT 1 FROM jav_idol_map fav_m JOIN jav_idol fav_i ON fav_i.id = fav_m.jav_idol_id WHERE fav_m.jav_id = jav.id AND fav_i.gender = ? AND fav_m.jav_idol_id IN (SELECT fav_entity.entity_id FROM jav_favorite_map fav_entity WHERE fav_entity.entity_type = ?))", models.ActorGenderFemale, JavFavoriteEntityIdol)
	}
	if filters.WorkAgeMin != nil {
		q = q.Where(javWorkAgeWhere(">="), *filters.WorkAgeMin)
	}
	if filters.WorkAgeMax != nil {
		q = q.Where(javWorkAgeWhere("<="), *filters.WorkAgeMax)
	}
	switch filters.Watched {
	case "watched":
		q = q.Where("jav.watched_ms > 0")
	case "unwatched":
		q = q.Where("jav.watched_ms = 0")
	}
	switch filters.MovieType {
	case "censored":
		q = q.Where("jav.is_uncensored = ?", false)
	case "uncensored":
		q = q.Where("jav.is_uncensored = ?", true)
	case "unknown":
		q = q.Where("jav.is_uncensored IS NULL")
	}
	actorCounts := filters.ActorCounts
	if len(actorCounts) == 0 && filters.SoloOnly {
		actorCounts = []int64{1}
	}
	if len(actorCounts) > 0 {
		soloJavs := store.conn.WithContext(ctx).
			Table("jav_idol_map jim_solo_count").
			Select("jim_solo_count.jav_id").
			Joins("JOIN jav_idol ji_solo_count ON ji_solo_count.id = jim_solo_count.jav_idol_id AND ji_solo_count.gender = ?", models.ActorGenderFemale).
			Group("jim_solo_count.jav_id").
			Having("COUNT(DISTINCT jim_solo_count.jav_idol_id) IN ?", actorCounts)
		includeNone := false
		for _, count := range actorCounts {
			if count == 0 {
				includeNone = true
				break
			}
		}
		if includeNone {
			q = q.Where("(jav.id IN (?) OR NOT EXISTS (SELECT 1 FROM jav_idol_map jim_none WHERE jim_none.jav_id = jav.id))", soloJavs)
		} else {
			q = q.Where("jav.id IN (?)", soloJavs)
		}
	}
	if len(tagIDs) > 0 {
		q = q.
			Joins("JOIN jav_tag_map jtm ON jtm.jav_id = jav.id").
			Where("jtm.provider IN ?", visibleTagProviders).
			Where("jtm.jav_tag_id IN ?", tagIDs).
			Group("jav.id").
			Having("COUNT(DISTINCT jtm.jav_tag_id) = ?", len(tagIDs))
	}
	if len(idolIDs) > 0 {
		q = q.
			Joins("JOIN jav_idol_map jim ON jim.jav_id = jav.id").
			Where("jim.jav_idol_id IN ?", idolIDs).
			Group("jav.id").
			Having("COUNT(DISTINCT jim.jav_idol_id) = ?", len(idolIDs))
	}
	return q
}

// ListJavFilterOptions returns faceted filter candidates for the current JAV
// result set. All counts use the same AND semantics as SearchJav.
func (store *Store) ListJavFilterOptions(ctx context.Context, idolIDs []int64, tagIDs []int64, search, prefix string, directoryIDs []int64, filters JavSearchFilters, optionSearches JavFilterOptionSearches, limit int) (JavFilterOptions, error) {
	if limit <= 0 {
		limit = 120
	}
	if limit > 500 {
		limit = 500
	}
	idolIDs = uniqueInt64s(idolIDs)
	tagIDs = uniqueInt64s(tagIDs)
	search = strings.TrimSpace(search)
	prefix = normalizeJavCodePrefix(prefix)
	matched := func() *gorm.DB {
		return store.buildJavFilter(ctx, idolIDs, tagIDs, search, prefix, directoryIDs, filters).
			Select("jav.id")
	}

	result := JavFilterOptions{
		Prefixes: []JavPrefixSummary{},
		Idols:    []JavIdolSummary{},
		Tags:     []JavTagCount{},
		Studios:  []JavStudioSummary{},
		Series:   []JavSeriesSummary{},
	}
	if err := store.conn.WithContext(ctx).Table("(?) matched", matched()).Count(&result.Total).Error; err != nil {
		return result, fmt.Errorf("count JAV filter matches: %w", err)
	}

	soloJavs := store.conn.WithContext(ctx).
		Table("jav_idol_map jim_solo_option").
		Select("jim_solo_option.jav_id").
		Joins("JOIN jav_idol ji_solo_option ON ji_solo_option.id = jim_solo_option.jav_idol_id AND ji_solo_option.gender = ?", models.ActorGenderFemale).
		Group("jim_solo_option.jav_id").
		Having("COUNT(DISTINCT jim_solo_option.jav_idol_id) = 1")
	if !filters.SoloOnly {
		if err := store.conn.WithContext(ctx).
			Table("(?) matched", matched()).
			Joins("JOIN (?) solo_jav ON solo_jav.jav_id = matched.id", soloJavs).
			Count(&result.SoloCount).Error; err != nil {
			return result, fmt.Errorf("count solo JAV filter option: %w", err)
		}
	}

	idolQuery := store.conn.WithContext(ctx).
		Table("(?) matched", matched()).
		Joins("JOIN jav_idol_map jim_option ON jim_option.jav_id = matched.id").
		Joins("JOIN jav_idol ji ON ji.id = jim_option.jav_idol_id").
		Where("ji.gender = ?", models.ActorGenderFemale)
	idolQuery = applyJavIdolSearch(idolQuery, optionSearches.Idol)
	if err := idolQuery.
		Select("ji.id, ji.gender, ji.name, ji.roman_name, ji.chinese_name, COUNT(DISTINCT matched.id) AS work_count").
		Group("ji.id, ji.gender, ji.name, ji.roman_name, ji.chinese_name").
		Order("work_count DESC, ji.name ASC, ji.id ASC").
		Limit(limit).
		Scan(&result.Idols).Error; err != nil {
		return result, fmt.Errorf("list JAV idol filter options: %w", err)
	}
	if err := store.attachJavIdolAliases(ctx, result.Idols); err != nil {
		return result, err
	}

	visibleProviders := visibleJavTagProviders()
	tagQuery := store.conn.WithContext(ctx).
		Table("(?) matched", matched()).
		Joins("JOIN jav_tag_map jtm_option ON jtm_option.jav_id = matched.id AND jtm_option.provider IN ?", visibleProviders).
		Joins("JOIN jav_tag jt ON jt.id = jtm_option.jav_tag_id")
	if tagSearch := strings.TrimSpace(optionSearches.Tag); tagSearch != "" {
		// A merged-away spelling must still find the surviving tag: LIKE alone
		// misses it (the old row is gone, and 内/內 differ), so also match rows
		// whose alias key contains the folded search term.
		like := fmt.Sprintf("%%%s%%", tagSearch)
		if aliasIDs := store.javTagAliasMatchIDs(ctx, tagSearch); len(aliasIDs) > 0 {
			tagQuery = tagQuery.Where("jt.name LIKE ? OR jt.id IN ?", like, aliasIDs)
		} else {
			tagQuery = tagQuery.Where("jt.name LIKE ?", like)
		}
	}
	if err := tagQuery.
		Select("jt.id, jt.name, CASE WHEN COALESCE(jt.is_user, 0) = 1 THEN ? ELSE ? END AS provider, COUNT(DISTINCT matched.id) AS count", int(metadata.ProviderUser), int(metadata.ProviderJavBus)).
		Group("jt.id, jt.name, jt.is_user").
		Order("count DESC, jt.name ASC, jt.id ASC").
		Limit(limit).
		Scan(&result.Tags).Error; err != nil {
		return result, fmt.Errorf("list JAV tag filter options: %w", err)
	}
	for i := range result.Tags {
		result.Tags[i].SimplifiedName = util.SimplifyChineseName(result.Tags[i].Name)
	}
	if err := store.attachJavTagAliases(ctx, result.Tags); err != nil {
		logging.Error("%v", err)
	}

	studioQuery := store.conn.WithContext(ctx).
		Table("(?) matched", matched()).
		Joins("JOIN jav j_option_studio ON j_option_studio.id = matched.id").
		Joins("LEFT JOIN jav_studio js ON js.id = j_option_studio.studio_id")
	if studioSearch := strings.TrimSpace(optionSearches.Studio); studioSearch != "" {
		studioQuery = applyJavStudioSearch(studioQuery, studioSearch)
	}
	if err := studioQuery.
		Select("COALESCE(js.id, 0) AS id, COALESCE(js.name, '') AS name, COUNT(DISTINCT matched.id) AS work_count").
		Group("js.id, js.name").
		Order("work_count DESC, name ASC, id ASC").
		Limit(limit).
		Scan(&result.Studios).Error; err != nil {
		return result, fmt.Errorf("list JAV studio filter options: %w", err)
	}
	if err := store.attachJavStudioAliases(ctx, result.Studios); err != nil {
		return result, err
	}

	seriesQuery := store.conn.WithContext(ctx).
		Table("(?) matched", matched()).
		Joins("JOIN jav j_option_series ON j_option_series.id = matched.id").
		Joins("JOIN jav_series js ON js.id = j_option_series.series_id")
	seriesQuery = applyJavSeriesSearch(seriesQuery, optionSearches.Series)
	if err := seriesQuery.
		Select("js.id, js.name, js.zh_name, js.studio_id, COUNT(DISTINCT matched.id) AS work_count").
		Group("js.id, js.name, js.zh_name, js.studio_id").
		Order("work_count DESC, js.name ASC, js.id ASC").
		Limit(limit).
		Scan(&result.Series).Error; err != nil {
		return result, fmt.Errorf("list JAV series filter options: %w", err)
	}

	prefixExpr := javCodePrefixSQL("j_option_prefix.code")
	prefixQuery := store.conn.WithContext(ctx).
		Table("(?) matched", matched()).
		Joins("JOIN jav j_option_prefix ON j_option_prefix.id = matched.id").
		Joins("LEFT JOIN jav_studio js ON js.id = j_option_prefix.studio_id").
		Where(prefixExpr + " <> ''")
	if prefixSearch := strings.TrimSpace(optionSearches.Prefix); prefixSearch != "" {
		like := fmt.Sprintf("%%%s%%", strings.ToUpper(prefixSearch))
		prefixQuery = prefixQuery.Where(prefixExpr+" LIKE ? OR js.name LIKE ?", like, fmt.Sprintf("%%%s%%", prefixSearch))
	}
	if err := prefixQuery.
		Select(prefixExpr + " AS prefix, GROUP_CONCAT(DISTINCT js.name) AS studio_name, COUNT(DISTINCT matched.id) AS work_count, MIN(j_option_prefix.code) AS sample_code").
		Group(prefixExpr).
		Order("work_count DESC, prefix ASC").
		Limit(limit).
		Scan(&result.Prefixes).Error; err != nil {
		return result, fmt.Errorf("list JAV prefix filter options: %w", err)
	}

	return result, nil
}

func normalizeJavCodePrefix(prefix string) string {
	prefix = strings.ToUpper(strings.TrimSpace(prefix))
	if prefix == "" {
		return ""
	}
	for _, r := range prefix {
		if (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') {
			continue
		}
		return ""
	}
	return prefix
}

func javFilterOptions(values []int64) (int64, int64, bool, int64) {
	studioID := int64(-1)
	seriesID := int64(0)
	soloOnly := false
	favoriteGroupID := int64(0)
	if len(values) > 0 && values[0] >= 0 {
		studioID = values[0]
	}
	if len(values) > 1 && values[1] > 0 {
		seriesID = values[1]
	}
	if len(values) > 2 && values[2] > 0 {
		soloOnly = true
	}
	if len(values) > 3 && values[3] > 0 {
		favoriteGroupID = values[3]
	}
	return studioID, seriesID, soloOnly, favoriteGroupID
}

// JavStudioSummary represents studio info with aggregated work count and a sample code for cover lookup.
type JavStudioSummary struct {
	ID              int64                        `json:"id"`
	Name            string                       `json:"name"`
	Aliases         []string                     `json:"aliases,omitempty" gorm:"-"`
	WorkCount       int64                        `json:"work_count"`
	CensoredCount   int64                        `json:"censored_count"`
	UncensoredCount int64                        `json:"uncensored_count"`
	SampleCode      string                       `json:"sample_code"`
	FavoriteCount   int64                        `json:"favorite_count"`
	CodePrefixes    []JavStudioCodePrefixSummary `json:"code_prefixes" gorm:"-"`
	Series          []JavSeriesSummary           `json:"series" gorm:"-"`
}

// JavSeriesSummary represents series info with aggregated work count and a sample code for cover lookup.
type JavSeriesSummary struct {
	ID            int64  `json:"id"`
	Name          string `json:"name"`
	ZhName        string `json:"zh_name"`
	StudioID      *int64 `json:"studio_id"`
	StudioName    string `json:"studio_name"`
	WorkCount     int64  `json:"work_count"`
	SampleCode    string `json:"sample_code"`
	FavoriteCount int64  `json:"favorite_count"`
	// FirstWorkUnix is the release date of the oldest work in the library this
	// idol appears in, used to show the age she had back then.
	FirstWorkUnix int64 `json:"first_work_unix" gorm:"-"`
	// LastWorkUnix is the release date of the newest linked work.
	LastWorkUnix int64 `json:"last_work_unix" gorm:"-"`
}

// buildJavStudioOrder maps a studio sort key to an SQL ORDER BY clause.
// "series" sorts by how many distinct series the studio has, "name" sorts by
// the studio name (first character), and the default keeps work count.
func buildJavStudioOrder(sort string) string {
	switch strings.ToLower(strings.TrimSpace(sort)) {
	case "name":
		return "js.name ASC, js.id ASC"
	case "name_desc":
		return "js.name DESC, js.id ASC"
	case "work_asc":
		return "work_count ASC, js.name ASC, js.id ASC"
	case "series":
		return "series_count DESC, work_count DESC, js.name ASC, js.id ASC"
	case "series_asc":
		return "series_count ASC, work_count DESC, js.name ASC, js.id ASC"
	case "code":
		return "code_count DESC, work_count DESC, js.name ASC, js.id ASC"
	case "code_asc":
		return "code_count ASC, work_count DESC, js.name ASC, js.id ASC"
	}
	return "work_count DESC, js.name ASC, js.id ASC"
}

// buildJavSeriesOrder maps a series sort key to an SQL ORDER BY clause.
func buildJavSeriesOrder(sort string) string {
	switch strings.ToLower(strings.TrimSpace(sort)) {
	case "name":
		return "js.name ASC, js.id ASC"
	case "name_desc":
		return "js.name DESC, js.id ASC"
	case "work_asc":
		return "work_count ASC, js.name ASC, js.id ASC"
	}
	return "work_count DESC, js.name ASC, js.id ASC"
}

func applyJavStudioSearch(q *gorm.DB, search string) *gorm.DB {
	search = strings.TrimSpace(search)
	if search == "" {
		return q
	}
	like := fmt.Sprintf("%%%s%%", search)
	return q.Where(
		"js.name LIKE ? OR EXISTS (SELECT 1 FROM jav_studio_alias jsa WHERE jsa.jav_studio_id = js.id AND jsa.alias LIKE ?)",
		like,
		like,
	)
}

func applyJavSeriesSearch(q *gorm.DB, search string) *gorm.DB {
	search = strings.TrimSpace(search)
	if search == "" {
		return q
	}
	like := fmt.Sprintf("%%%s%%", search)
	return q.Where("js.name LIKE ? OR js.zh_name LIKE ?", like, like)
}

// studioSummaryCountColumns counts visible works, splitting them by censored
// state so the studio list can be filtered and labelled by movie type.
const studioSummaryCountColumns = `COUNT(DISTINCT j.id) AS work_count,
 COUNT(DISTINCT CASE WHEN j.is_uncensored = 0 THEN j.id END) AS censored_count,
 COUNT(DISTINCT CASE WHEN j.is_uncensored = 1 THEN j.id END) AS uncensored_count`

// ListJavStudios returns studios ordered by visible work count descending.
func (store *Store) ListJavStudios(ctx context.Context, search, movieType string, limit, offset int, directoryIDs []int64, favoriteGroupIDs ...int64) ([]JavStudioSummary, int64, error) {
	return store.ListJavStudiosSorted(ctx, search, movieType, "", limit, offset, directoryIDs, favoriteGroupIDs...)
}

// ListJavStudiosSorted lists studios ordered by sort: "name", "name_desc",
// "work", "work_asc", "series" or "series_asc". Empty or unknown values keep
// the historical work-count ordering. movieType ("censored" or "uncensored")
// keeps only studios with at least one visible work of that type.
func (store *Store) ListJavStudiosSorted(ctx context.Context, search, movieType, sort string, limit, offset int, directoryIDs []int64, favoriteGroupIDs ...int64) ([]JavStudioSummary, int64, error) {
	if limit <= 0 {
		limit = 100
	}
	if offset < 0 {
		offset = 0
	}
	favoriteGroupID := int64(0)
	if len(favoriteGroupIDs) > 0 && favoriteGroupIDs[0] > 0 {
		favoriteGroupID = favoriteGroupIDs[0]
	}

	var items []JavStudioSummary
	base := store.conn.WithContext(ctx).
		Table("jav_studio js").
		Joins("JOIN jav j ON j.studio_id = js.id").
		Joins("JOIN video_location vl ON vl.jav_id = j.id").
		Joins("JOIN directory d ON d.id = vl.directory_id").
		Where(activeDirectoryWhereSQL("d"))
	base = applyDirectoryFilter(base, "vl", directoryIDs)
	base = applyJavStudioSearch(base, search)
	if favoriteGroupID > 0 {
		base = base.Joins("JOIN jav_favorite_map jfm_filter ON jfm_filter.entity_id = js.id AND jfm_filter.entity_type = ? AND jfm_filter.jav_favorite_group_id = ?", JavFavoriteEntityStudio, favoriteGroupID)
	}
	// Filter studios by membership while keeping the full visible work counts.
	if movieType != "" {
		base = base.Having("MAX(CASE WHEN j.is_uncensored = ? THEN 1 ELSE 0 END) = 1", movieType == "uncensored")
	}
	// The total counts the matching studios, not their works, so it has to run
	// over the same grouping the page query uses.
	var total int64
	ids := base.Session(&gorm.Session{}).Group("js.id").Select("js.id")
	if err := store.conn.WithContext(ctx).Table("(?) AS matching_studios", ids).Count(&total).Error; err != nil {
		return nil, 0, fmt.Errorf("count jav studios: %w", err)
	}
	order := buildJavStudioOrder(sort)
	if favoriteGroupID > 0 {
		order = "jfm_filter.sort_order ASC, js.name ASC, js.id ASC"
	}
	if err := base.
		Joins("LEFT JOIN (?) favorite_counts ON favorite_counts.entity_id = js.id", store.buildFavoriteCountQuery(ctx, JavFavoriteEntityStudio)).
		Select("js.id, js.name, " + studioSummaryCountColumns + ", COUNT(DISTINCT NULLIF(j.series_id, 0)) AS series_count, COUNT(DISTINCT NULLIF(" + javCodePrefixSQL("j.code") + ", '')) AS code_count, MIN(j.code) AS sample_code, COALESCE(favorite_counts.favorite_count, 0) AS favorite_count").
		Group("js.id, js.name, favorite_counts.favorite_count").
		Order(order).
		Limit(limit).
		Offset(offset).
		Scan(&items).Error; err != nil {
		return nil, 0, fmt.Errorf("list jav studios: %w", err)
	}
	if err := store.attachJavStudioCodePrefixes(ctx, items, directoryIDs); err != nil {
		return nil, 0, err
	}
	if err := store.attachJavStudioSeries(ctx, items, directoryIDs); err != nil {
		return nil, 0, err
	}
	if err := store.attachJavStudioAliases(ctx, items); err != nil {
		return nil, 0, err
	}

	return items, total, nil
}

// GetJavStudioSummary returns one studio summary for hover preview usage.
func (store *Store) GetJavStudioSummary(ctx context.Context, studioID int64, directoryIDs []int64) (*JavStudioSummary, error) {
	if studioID <= 0 {
		return nil, errors.New("studio id must be positive")
	}

	var item JavStudioSummary
	query := store.conn.WithContext(ctx).
		Table("jav_studio js").
		Joins("JOIN jav j ON j.studio_id = js.id").
		Joins("JOIN video_location vl ON vl.jav_id = j.id").
		Joins("JOIN directory d ON d.id = vl.directory_id").
		Where("js.id = ?", studioID).
		Where(activeDirectoryWhereSQL("d"))
	query = applyDirectoryFilter(query, "vl", directoryIDs)
	tx := query.
		Joins("LEFT JOIN (?) favorite_counts ON favorite_counts.entity_id = js.id", store.buildFavoriteCountQuery(ctx, JavFavoriteEntityStudio)).
		Select("js.id, js.name, " + studioSummaryCountColumns + ", MIN(j.code) AS sample_code, COALESCE(favorite_counts.favorite_count, 0) AS favorite_count").
		Group("js.id, js.name, favorite_counts.favorite_count").
		Limit(1).
		Scan(&item)
	if tx.Error != nil {
		return nil, fmt.Errorf("get jav studio summary: %w", tx.Error)
	}
	if tx.RowsAffected == 0 {
		return nil, gorm.ErrRecordNotFound
	}
	items := []JavStudioSummary{item}
	if err := store.attachJavStudioCodePrefixes(ctx, items, directoryIDs); err != nil {
		return nil, err
	}
	if err := store.attachJavStudioSeries(ctx, items, directoryIDs); err != nil {
		return nil, err
	}
	if err := store.attachJavStudioAliases(ctx, items); err != nil {
		return nil, err
	}
	item = items[0]
	return &item, nil
}

// ListJavStudioOptions returns all studios for edit and merge selectors.
func (store *Store) ListJavStudioOptions(ctx context.Context, search string, limit, offset int) ([]JavStudioSummary, int64, error) {
	if limit <= 0 {
		limit = 100
	}
	if offset < 0 {
		offset = 0
	}

	base := store.conn.WithContext(ctx).Table("jav_studio js")
	base = applyJavStudioSearch(base, search)

	var total int64
	if err := base.Count(&total).Error; err != nil {
		return nil, 0, fmt.Errorf("count jav studio options: %w", err)
	}

	var items []JavStudioSummary
	if err := base.
		Select("js.id, js.name").
		Order("js.name ASC, js.id ASC").
		Limit(limit).
		Offset(offset).
		Scan(&items).Error; err != nil {
		return nil, 0, fmt.Errorf("list jav studio options: %w", err)
	}
	if err := store.attachJavStudioAliases(ctx, items); err != nil {
		return nil, 0, err
	}
	return items, total, nil
}

func (store *Store) attachJavStudioAliases(ctx context.Context, items []JavStudioSummary) error {
	if len(items) == 0 {
		return nil
	}
	ids := make([]int64, 0, len(items))
	indexByID := make(map[int64]int, len(items))
	for i, item := range items {
		if item.ID > 0 {
			ids = append(ids, item.ID)
			indexByID[item.ID] = i
		}
	}
	if len(ids) == 0 {
		return nil
	}
	var rows []struct {
		JavStudioID int64  `gorm:"column:jav_studio_id"`
		Alias       string `gorm:"column:alias"`
	}
	if err := store.conn.WithContext(ctx).
		Model(&models.JavStudioAlias{}).
		Select("jav_studio_id, alias").
		Where("jav_studio_id IN ?", ids).
		Order("alias ASC").
		Scan(&rows).Error; err != nil {
		return fmt.Errorf("load jav studio aliases: %w", err)
	}
	for _, row := range rows {
		index, ok := indexByID[row.JavStudioID]
		if !ok {
			continue
		}
		alias := strings.TrimSpace(row.Alias)
		if alias != "" {
			items[index].Aliases = append(items[index].Aliases, alias)
		}
	}
	return nil
}

// UpdateJavStudioProfile updates a studio name and replaces its aliases.
func (store *Store) UpdateJavStudioProfile(ctx context.Context, studioID int64, input JavStudioUpdateInput, directoryIDs []int64) (*JavStudioSummary, error) {
	if studioID <= 0 {
		return nil, errors.New("studio id must be positive")
	}
	input.Name = strings.TrimSpace(input.Name)
	if input.Name == "" {
		return nil, errors.New("studio name cannot be empty")
	}

	if err := store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var existing models.JavStudio
		if err := tx.Where("id = ?", studioID).First(&existing).Error; err != nil {
			return fmt.Errorf("find jav studio: %w", err)
		}

		var duplicateNameCount int64
		if err := tx.Model(&models.JavStudio{}).
			Where("id <> ? AND name = ?", studioID, input.Name).
			Count(&duplicateNameCount).Error; err != nil {
			return fmt.Errorf("check jav studio name: %w", err)
		}
		if duplicateNameCount > 0 {
			return errors.New("studio name already exists")
		}
		var nameAliasConflict int64
		if err := tx.Model(&models.JavStudioAlias{}).
			Where("jav_studio_id <> ? AND alias = ?", studioID, input.Name).
			Count(&nameAliasConflict).Error; err != nil {
			return fmt.Errorf("check jav studio name aliases: %w", err)
		}
		if nameAliasConflict > 0 {
			return errors.New("studio name conflicts with another studio alias")
		}

		aliases := normalizeJavStudioAliases(input.Aliases, input.Name)
		if err := validateJavStudioAliasesTx(tx, studioID, aliases); err != nil {
			return err
		}
		if err := tx.Model(&models.JavStudio{}).
			Where("id = ?", studioID).
			Update("name", input.Name).Error; err != nil {
			return fmt.Errorf("update jav studio: %w", err)
		}
		return replaceJavStudioAliasesTx(tx, studioID, aliases)
	}); err != nil {
		return nil, err
	}

	return store.GetJavStudioSummary(ctx, studioID, directoryIDs)
}

func normalizeJavStudioAliases(values []string, ownName string) []string {
	ownName = strings.TrimSpace(ownName)
	seen := map[string]bool{}
	aliases := make([]string, 0, len(values))
	for _, value := range values {
		alias := strings.TrimSpace(value)
		if alias == "" || alias == ownName || seen[alias] {
			continue
		}
		seen[alias] = true
		aliases = append(aliases, alias)
	}
	return aliases
}

func validateJavStudioAliasesTx(tx *gorm.DB, studioID int64, aliases []string) error {
	if len(aliases) == 0 {
		return nil
	}
	var nameConflict int64
	if err := tx.Model(&models.JavStudio{}).
		Where("id <> ? AND name IN ?", studioID, aliases).
		Count(&nameConflict).Error; err != nil {
		return fmt.Errorf("check jav studio alias names: %w", err)
	}
	if nameConflict > 0 {
		return errors.New("studio alias conflicts with another studio name")
	}
	var aliasConflict int64
	if err := tx.Model(&models.JavStudioAlias{}).
		Where("jav_studio_id <> ? AND alias IN ?", studioID, aliases).
		Count(&aliasConflict).Error; err != nil {
		return fmt.Errorf("check jav studio aliases: %w", err)
	}
	if aliasConflict > 0 {
		return errors.New("studio alias already exists")
	}
	return nil
}

func replaceJavStudioAliasesTx(tx *gorm.DB, studioID int64, aliases []string) error {
	if err := tx.Where("jav_studio_id = ?", studioID).Delete(&models.JavStudioAlias{}).Error; err != nil {
		return fmt.Errorf("delete jav studio aliases: %w", err)
	}
	if len(aliases) == 0 {
		return nil
	}
	now := time.Now()
	rows := make([]models.JavStudioAlias, 0, len(aliases))
	for _, alias := range aliases {
		rows = append(rows, models.JavStudioAlias{
			JavStudioID: studioID,
			Alias:       alias,
			CreatedAt:   now,
		})
	}
	if err := tx.Create(&rows).Error; err != nil {
		return fmt.Errorf("create jav studio aliases: %w", err)
	}
	return nil
}

func (store *Store) attachJavStudioCodePrefixes(ctx context.Context, items []JavStudioSummary, directoryIDs []int64) error {
	if len(items) == 0 {
		return nil
	}
	ids := make([]int64, 0, len(items))
	indexByID := make(map[int64]int, len(items))
	for i, item := range items {
		if item.ID > 0 {
			ids = append(ids, item.ID)
			indexByID[item.ID] = i
		}
	}
	if len(ids) == 0 {
		return nil
	}

	prefixExpr := javCodePrefixSQL("j.code")
	type row struct {
		StudioID  int64  `gorm:"column:studio_id"`
		Prefix    string `gorm:"column:prefix"`
		WorkCount int64  `gorm:"column:work_count"`
	}
	var rows []row
	query := store.conn.WithContext(ctx).
		Table("jav j").
		Select("j.studio_id, "+prefixExpr+" AS prefix, COUNT(DISTINCT j.id) AS work_count").
		Joins("JOIN video_location vl ON vl.jav_id = j.id").
		Joins("JOIN directory d ON d.id = vl.directory_id").
		Where("j.studio_id IN ?", ids).
		Where(prefixExpr + " <> ''").
		Where(activeDirectoryWhereSQL("d")).
		Group("j.studio_id, " + prefixExpr).
		Order("j.studio_id, prefix")
	query = applyDirectoryFilter(query, "vl", directoryIDs)
	if err := query.Scan(&rows).Error; err != nil {
		return fmt.Errorf("load jav studio code prefixes: %w", err)
	}
	for _, r := range rows {
		i, ok := indexByID[r.StudioID]
		if !ok {
			continue
		}
		prefix := strings.TrimSpace(r.Prefix)
		if prefix != "" {
			items[i].CodePrefixes = append(items[i].CodePrefixes, JavStudioCodePrefixSummary{
				Prefix:    prefix,
				WorkCount: r.WorkCount,
			})
		}
	}
	return nil
}

func (store *Store) attachJavStudioSeries(ctx context.Context, items []JavStudioSummary, directoryIDs []int64) error {
	if len(items) == 0 {
		return nil
	}
	ids := make([]int64, 0, len(items))
	indexByID := make(map[int64]int, len(items))
	for i, item := range items {
		if item.ID > 0 {
			ids = append(ids, item.ID)
			indexByID[item.ID] = i
		}
	}
	if len(ids) == 0 {
		return nil
	}

	type row struct {
		ParentStudioID int64  `gorm:"column:parent_studio_id"`
		ZhName         string `gorm:"column:zh_name"`
		ID             int64  `gorm:"column:id"`
		Name           string `gorm:"column:name"`
		StudioID       *int64 `gorm:"column:studio_id"`
		StudioName     string `gorm:"column:studio_name"`
		WorkCount      int64  `gorm:"column:work_count"`
		SampleCode     string `gorm:"column:sample_code"`
		FavoriteCount  int64  `gorm:"column:favorite_count"`
	}
	var rows []row
	query := store.conn.WithContext(ctx).
		Table("jav j").
		Select("j.studio_id AS parent_studio_id, js.id, js.name, js.zh_name, js.studio_id, COALESCE(jst.name, '') AS studio_name, COUNT(DISTINCT j.id) AS work_count, MIN(j.code) AS sample_code, COALESCE(favorite_counts.favorite_count, 0) AS favorite_count").
		Joins("JOIN jav_series js ON j.series_id = js.id").
		Joins("LEFT JOIN jav_studio jst ON jst.id = js.studio_id").
		Joins("JOIN video_location vl ON vl.jav_id = j.id").
		Joins("JOIN directory d ON d.id = vl.directory_id").
		Joins("LEFT JOIN (?) favorite_counts ON favorite_counts.entity_id = js.id", store.buildFavoriteCountQuery(ctx, JavFavoriteEntitySeries)).
		Where("j.studio_id IN ?", ids).
		Where(activeDirectoryWhereSQL("d")).
		Group("j.studio_id, js.id, js.name, js.zh_name, js.studio_id, jst.name, favorite_counts.favorite_count").
		Order("j.studio_id, work_count DESC, js.name ASC")
	query = applyDirectoryFilter(query, "vl", directoryIDs)
	if err := query.Scan(&rows).Error; err != nil {
		return fmt.Errorf("load jav studio series: %w", err)
	}
	for _, r := range rows {
		i, ok := indexByID[r.ParentStudioID]
		if !ok {
			continue
		}
		items[i].Series = append(items[i].Series, JavSeriesSummary{
			ZhName:        r.ZhName,
			ID:            r.ID,
			Name:          strings.TrimSpace(r.Name),
			StudioID:      r.StudioID,
			StudioName:    strings.TrimSpace(r.StudioName),
			WorkCount:     r.WorkCount,
			SampleCode:    strings.TrimSpace(r.SampleCode),
			FavoriteCount: r.FavoriteCount,
		})
	}
	return nil
}

// ListStudioCoverCodes returns a prioritized list of codes for a studio.
func (store *Store) ListStudioCoverCodes(ctx context.Context, studioID int64, directoryIDs []int64) ([]string, error) {
	if studioID <= 0 {
		return nil, errors.New("studio id must be positive")
	}
	var codes []string
	query := store.conn.WithContext(ctx).
		Table("jav j").
		Select("j.code").
		Joins("JOIN video_location vl ON vl.jav_id = j.id").
		Joins("JOIN directory d ON d.id = vl.directory_id").
		Where("j.studio_id = ?", studioID).
		Where(activeDirectoryWhereSQL("d"))
	query = applyDirectoryFilter(query, "vl", directoryIDs)
	if err := query.
		Group("j.code").
		Order("j.code").
		Pluck("j.code", &codes).Error; err != nil {
		return nil, fmt.Errorf("list studio cover codes: %w", err)
	}
	return codes, nil
}

// ListJavSeries returns series ordered by visible work count descending.
func (store *Store) ListJavSeries(ctx context.Context, search string, limit, offset int, directoryIDs []int64, favoriteGroupIDs ...int64) ([]JavSeriesSummary, int64, error) {
	return store.ListJavSeriesSorted(ctx, search, "", limit, offset, directoryIDs, favoriteGroupIDs...)
}

// ListJavSeriesSorted lists series ordered by sort: "name", "name_desc",
// "work" or "work_asc". Empty or unknown values keep the historical
// work-count ordering.
func (store *Store) ListJavSeriesSorted(ctx context.Context, search, sort string, limit, offset int, directoryIDs []int64, favoriteGroupIDs ...int64) ([]JavSeriesSummary, int64, error) {
	if limit <= 0 {
		limit = 100
	}
	if offset < 0 {
		offset = 0
	}
	favoriteGroupID := int64(0)
	if len(favoriteGroupIDs) > 0 && favoriteGroupIDs[0] > 0 {
		favoriteGroupID = favoriteGroupIDs[0]
	}
	countBase := store.conn.WithContext(ctx).
		Table("jav_series js").
		Joins("JOIN jav j ON j.series_id = js.id").
		Joins("JOIN video_location vl ON vl.jav_id = j.id").
		Joins("JOIN directory d ON d.id = vl.directory_id").
		Where("COALESCE(js.is_english, 0) = 0").
		Where(activeDirectoryWhereSQL("d"))
	countBase = applyDirectoryFilter(countBase, "vl", directoryIDs)
	countBase = applyJavSeriesSearch(countBase, search)
	if favoriteGroupID > 0 {
		countBase = countBase.Joins("JOIN jav_favorite_map jfm_filter ON jfm_filter.entity_id = js.id AND jfm_filter.entity_type = ? AND jfm_filter.jav_favorite_group_id = ?", JavFavoriteEntitySeries, favoriteGroupID)
	}

	var total int64
	if err := countBase.Distinct("js.id").Count(&total).Error; err != nil {
		return nil, 0, fmt.Errorf("count jav series: %w", err)
	}

	var items []JavSeriesSummary
	base := store.conn.WithContext(ctx).
		Table("jav_series js").
		Joins("JOIN jav j ON j.series_id = js.id").
		Joins("LEFT JOIN jav_studio jst ON jst.id = js.studio_id").
		Joins("JOIN video_location vl ON vl.jav_id = j.id").
		Joins("JOIN directory d ON d.id = vl.directory_id").
		Where("COALESCE(js.is_english, 0) = 0").
		Where(activeDirectoryWhereSQL("d"))
	base = applyDirectoryFilter(base, "vl", directoryIDs)
	base = applyJavSeriesSearch(base, search)
	if favoriteGroupID > 0 {
		base = base.Joins("JOIN jav_favorite_map jfm_filter ON jfm_filter.entity_id = js.id AND jfm_filter.entity_type = ? AND jfm_filter.jav_favorite_group_id = ?", JavFavoriteEntitySeries, favoriteGroupID)
	}
	order := buildJavSeriesOrder(sort)
	if favoriteGroupID > 0 {
		order = "jfm_filter.sort_order ASC, js.name ASC, js.id ASC"
	}
	if err := base.
		Joins("LEFT JOIN (?) favorite_counts ON favorite_counts.entity_id = js.id", store.buildFavoriteCountQuery(ctx, JavFavoriteEntitySeries)).
		Select("js.id, js.name, js.zh_name, js.studio_id, jst.name AS studio_name, COUNT(DISTINCT j.id) AS work_count, MIN(j.code) AS sample_code, COALESCE(favorite_counts.favorite_count, 0) AS favorite_count").
		Group("js.id, js.name, js.zh_name, js.studio_id, jst.name, favorite_counts.favorite_count").
		Order(order).
		Limit(limit).
		Offset(offset).
		Scan(&items).Error; err != nil {
		return nil, 0, fmt.Errorf("list jav series: %w", err)
	}

	return items, total, nil
}

// GetJavSeriesSummary returns one series summary for hover preview usage.
func (store *Store) GetJavSeriesSummary(ctx context.Context, seriesID int64, directoryIDs []int64) (*JavSeriesSummary, error) {
	if seriesID <= 0 {
		return nil, errors.New("series id must be positive")
	}

	var item JavSeriesSummary
	query := store.conn.WithContext(ctx).
		Table("jav_series js").
		Joins("JOIN jav j ON j.series_id = js.id").
		Joins("LEFT JOIN jav_studio jst ON jst.id = js.studio_id").
		Joins("JOIN video_location vl ON vl.jav_id = j.id").
		Joins("JOIN directory d ON d.id = vl.directory_id").
		Where("js.id = ?", seriesID).
		Where("COALESCE(js.is_english, 0) = 0").
		Where(activeDirectoryWhereSQL("d"))
	query = applyDirectoryFilter(query, "vl", directoryIDs)
	tx := query.
		Joins("LEFT JOIN (?) favorite_counts ON favorite_counts.entity_id = js.id", store.buildFavoriteCountQuery(ctx, JavFavoriteEntitySeries)).
		Select("js.id, js.name, js.zh_name, js.studio_id, jst.name AS studio_name, COUNT(DISTINCT j.id) AS work_count, MIN(j.code) AS sample_code, COALESCE(favorite_counts.favorite_count, 0) AS favorite_count").
		Group("js.id, js.name, js.zh_name, js.studio_id, jst.name, favorite_counts.favorite_count").
		Limit(1).
		Scan(&item)
	if tx.Error != nil {
		return nil, fmt.Errorf("get jav series summary: %w", tx.Error)
	}
	if tx.RowsAffected == 0 {
		return nil, gorm.ErrRecordNotFound
	}
	return &item, nil
}

// ListSeriesCoverCodes returns a prioritized list of codes for a series.
func (store *Store) ListSeriesCoverCodes(ctx context.Context, seriesID int64, directoryIDs []int64) ([]string, error) {
	if seriesID <= 0 {
		return nil, errors.New("series id must be positive")
	}
	var codes []string
	query := store.conn.WithContext(ctx).
		Table("jav j").
		Select("j.code").
		Joins("JOIN video_location vl ON vl.jav_id = j.id").
		Joins("JOIN directory d ON d.id = vl.directory_id").
		Where("j.series_id = ?", seriesID).
		Where(activeDirectoryWhereSQL("d"))
	query = applyDirectoryFilter(query, "vl", directoryIDs)
	if err := query.
		Group("j.code").
		Order("j.code").
		Pluck("j.code", &codes).Error; err != nil {
		return nil, fmt.Errorf("list series cover codes: %w", err)
	}
	return codes, nil
}

// JavIdolSummary represents idol info with aggregated work count and cover selection.
type JavIdolSummary struct {
	ID            int64      `json:"id"`
	Gender        string     `json:"gender"`
	Name          string     `json:"name"`
	Aliases       []string   `json:"aliases,omitempty" gorm:"-"`
	RomanName     string     `json:"roman_name"`
	ChineseName   string     `json:"chinese_name"`
	HeightCM      *int       `json:"height_cm"`
	WeightKG      *int       `json:"weight_kg"`
	BirthDate     *time.Time `json:"birth_date"`
	Bust          *int       `json:"bust"`
	Waist         *int       `json:"waist"`
	Hips          *int       `json:"hips"`
	Cup           *int       `json:"cup"`
	WorkCount     int64      `json:"work_count"`
	CoverJavID    *int64     `json:"cover_jav_id"`
	CoverCode     string     `json:"cover_code"`
	CoverCropLeft float64    `json:"cover_crop_left"`
	// CoverCropTop is the vertical crop anchor chosen in the cover editor. Nil
	// means the user never picked one, so the card keeps its default anchor.
	CoverCropTop *float64 `json:"cover_crop_top"`
	// CoverImage mirrors models.JavIdol.CoverImage so the frontend can tell a
	// custom uploaded/downloaded cover apart from one borrowed from a work.
	CoverImage    string `json:"cover_image"`
	FavoriteCount int64  `json:"favorite_count"`
	// DebutYear / RetireYear come from the actress profile's AV出演期間;
	// RetireAge is derived from the retire year and the birth date.
	DebutYear  *int `json:"debut_year"`
	RetireYear *int `json:"retire_year"`
	RetireAge  int  `json:"retire_age" gorm:"-"`
	// FirstWorkUnix is the release date of the oldest work in the library this
	// idol appears in, used to show the age she had back then.
	FirstWorkUnix int64 `json:"first_work_unix" gorm:"-"`
	// LastWorkUnix is the release date of the newest linked work.
	LastWorkUnix int64 `json:"last_work_unix" gorm:"-"`
}

// JavIdolIntRange is an inclusive numeric range used by idol profile filters.
type JavIdolIntRange struct {
	Min *int
	Max *int
}

// JavIdolFilters contains optional profile ranges for the idol list.
type JavIdolFilters struct {
	// Gender restricts the list to female or male actors. Empty means female,
	// which preserves the behaviour of every pre-existing caller.
	Gender string
	Height JavIdolIntRange
	Age    JavIdolIntRange
	Cup    JavIdolIntRange
	Bust   JavIdolIntRange
	Waist  JavIdolIntRange
	Hips   JavIdolIntRange
	// Retired filters on whether the profile states a retirement year.
	// Nil means no filter.
	Retired *bool
	// FavoriteOnly keeps only idols that sit in a favourite group.
	FavoriteOnly bool
	// FavoriteExclude drops idols that sit in any favourite group.
	FavoriteExclude bool
	// SoloOnly keeps only idols that have at least one visible solo work.
	// The API defaults it to true; false lists every idol.
	SoloOnly bool
}

// JavIdolCoverOption represents one visible JAV work that can be used as an idol card cover.
type JavIdolCoverOption struct {
	ID      int64  `json:"id"`
	Code    string `json:"code"`
	Title   string `json:"title"`
	ZhTitle string `json:"zh_title"`
	Solo    bool   `json:"solo"`
}

// applyJavIdolGender keeps female and male actor lists strictly separated. An
// empty gender means female so pre-existing callers never see male actors.
func applyJavIdolGender(q *gorm.DB, gender string) *gorm.DB {
	return q.Where("ji.gender = ?", models.NormalizeActorGender(gender))
}

// javIdolNameSearchSQL matches an idol by any of her stored names or aliases.
// Shared by the idol list and deleted-record search so both stay in sync.
const javIdolNameSearchSQL = "ji.name LIKE ? OR ji.roman_name LIKE ? OR ji.chinese_name LIKE ? OR EXISTS (SELECT 1 FROM jav_idol_alias jia WHERE jia.jav_idol_id = ji.id AND jia.alias LIKE ?)"

func applyJavIdolSearch(q *gorm.DB, search string) *gorm.DB {
	search = strings.TrimSpace(search)
	if search == "" {
		return q
	}
	like := fmt.Sprintf("%%%s%%", search)
	return q.Where(javIdolNameSearchSQL, like, like, like, like)
}

// buildVisibleIdolCoverQuery finds a default cover from any visible work the
// actor appears in. Co-starred/group performances count too, so an actor is
// listed as long as they have at least one visible performance. The gender
// filter keeps male and female actors separate when resolving covers; an empty
// gender accepts every linked actor, as shared favourite-group counts expect.
func (store *Store) buildVisibleIdolCoverQuery(ctx context.Context, directoryIDs []int64, gender string) *gorm.DB {
	visibleJavs := store.conn.WithContext(ctx).
		Table("jav_idol_map jim_count").
		Select("jim_count.jav_id")
	if gender != "" {
		visibleJavs = visibleJavs.
			Joins("JOIN jav_idol ji_count ON ji_count.id = jim_count.jav_idol_id AND ji_count.gender = ?", models.NormalizeActorGender(gender))
	}
	// Any visible performance qualifies; previously only solo works did.
	visibleJavs = visibleJavs.
		Group("jim_count.jav_id")

	query := store.conn.WithContext(ctx).
		Table("jav_idol_map jim_solo").
		Select("jim_solo.jav_idol_id, MIN(j_solo.code) AS cover_code").
		Joins("JOIN (?) solo_jav ON solo_jav.jav_id = jim_solo.jav_id", visibleJavs).
		Joins("JOIN jav j_solo ON j_solo.id = jim_solo.jav_id").
		Joins("JOIN video_location vl_solo ON vl_solo.jav_id = jim_solo.jav_id").
		Joins("JOIN directory d_solo ON d_solo.id = vl_solo.directory_id").
		Where(activeDirectoryWhereSQL("d_solo"))
	query = applyDirectoryFilter(query, "vl_solo", directoryIDs)
	return query.
		Group("jim_solo.jav_idol_id")
}

func (store *Store) buildVisibleSoloIdolCoverQuery(ctx context.Context, directoryIDs []int64, gender string) *gorm.DB {
	// A solo work has exactly one actor of the requested gender linked. Counting
	// only female links keeps a work with a male co-star counted as a solo work.
	visibleJavs := store.conn.WithContext(ctx).
		Table("jav_idol_map jim_count").
		Select("jim_count.jav_id").
		Joins("JOIN jav_idol ji_count ON ji_count.id = jim_count.jav_idol_id AND ji_count.gender = ?", models.NormalizeActorGender(gender)).
		Group("jim_count.jav_id").
		Having("COUNT(DISTINCT jim_count.jav_idol_id) = 1")

	query := store.conn.WithContext(ctx).
		Table("jav_idol_map jim_solo").
		Select("jim_solo.jav_idol_id, MIN(j_solo.code) AS cover_code").
		Joins("JOIN jav_idol ji_solo ON ji_solo.id = jim_solo.jav_idol_id AND ji_solo.gender = ?", models.NormalizeActorGender(gender)).
		Joins("JOIN (?) solo_jav ON solo_jav.jav_id = jim_solo.jav_id", visibleJavs).
		Joins("JOIN jav j_solo ON j_solo.id = jim_solo.jav_id").
		Joins("JOIN video_location vl_solo ON vl_solo.jav_id = jim_solo.jav_id").
		Joins("JOIN directory d_solo ON d_solo.id = vl_solo.directory_id").
		Where(activeDirectoryWhereSQL("d_solo"))
	query = applyDirectoryFilter(query, "vl_solo", directoryIDs)
	return query.
		Group("jim_solo.jav_idol_id")
}

func (store *Store) buildVisibleIdolWorkCountQuery(ctx context.Context, directoryIDs []int64) *gorm.DB {
	query := store.conn.WithContext(ctx).
		Table("jav_idol_map jim").
		Select("jim.jav_idol_id, COUNT(DISTINCT jim.jav_id) AS work_count").
		Joins("JOIN video_location vl ON vl.jav_id = jim.jav_id").
		Joins("JOIN directory d ON d.id = vl.directory_id").
		Where(activeDirectoryWhereSQL("d"))
	query = applyDirectoryFilter(query, "vl", directoryIDs)
	return query.
		Group("jim.jav_idol_id")
}

// GetJavIdolSummary returns an existing idol for previews and edit responses,
// regardless of whether the idol has visible solo works.
// ScrapedJavTagNames lists one work's tag names that came from scrape
// providers; hand-added tags are left out.
func (store *Store) ScrapedJavTagNames(ctx context.Context, javID int64) ([]string, error) {
	if javID <= 0 {
		return nil, nil
	}
	var names []string
	err := store.conn.WithContext(ctx).
		Table("jav_tag_map AS m").
		Select("DISTINCT t.name").
		Joins("JOIN jav_tag t ON t.id = m.jav_tag_id").
		Where("m.jav_id = ?", javID).
		Where("m.provider <> ?", int(metadata.ProviderUser)).
		Order("t.name").
		Pluck("t.name", &names).Error
	if err != nil {
		return nil, err
	}
	return names, nil
}

// JavIdolGendersByName maps the stored gender of the named performers. Sources
// label the cast inconsistently, so the cast a scrape returns is split with what
// the library already knows instead of trusting one page's markup.
func (store *Store) JavIdolGendersByName(ctx context.Context, names []string) (map[string]string, error) {
	clean := make([]string, 0, len(names))
	seen := make(map[string]struct{}, len(names))
	for _, name := range names {
		name = strings.TrimSpace(name)
		if name == "" {
			continue
		}
		if _, ok := seen[name]; ok {
			continue
		}
		seen[name] = struct{}{}
		clean = append(clean, name)
	}
	genders := make(map[string]string, len(clean))
	if len(clean) == 0 {
		return genders, nil
	}
	var rows []struct {
		Name   string
		Gender string
	}
	if err := store.conn.WithContext(ctx).
		Table("jav_idol").
		Select("name, gender").
		Where("name IN ?", clean).
		Scan(&rows).Error; err != nil {
		return nil, err
	}
	for _, row := range rows {
		genders[row.Name] = row.Gender
	}
	return genders, nil
}

// idolRetireAge is the age at retirement: the birth year subtracted from the
// retire year. Exact days are unknown (the profile only gives years), so the
// year difference is what can honestly be shown.
func idolRetireAge(birth *time.Time, retireYear *int) int {
	if birth == nil || retireYear == nil || *retireYear <= 0 {
		return 0
	}
	age := *retireYear - birth.Year()
	if age <= 0 || age > 120 {
		return 0
	}
	return age
}

func fillIdolRetireAges(rows []JavIdolSummary) {
	for index := range rows {
		rows[index].RetireAge = idolRetireAge(rows[index].BirthDate, rows[index].RetireYear)
	}
}

func (store *Store) GetJavIdolSummary(ctx context.Context, idolID int64, directoryIDs []int64) (*JavIdolSummary, error) {
	if idolID <= 0 {
		return nil, errors.New("idol id must be positive")
	}

	var item JavIdolSummary
	var actorGender string
	if err := store.conn.WithContext(ctx).
		Table("jav_idol").
		Select("gender").
		Where("id = ?", idolID).
		Scan(&actorGender).Error; err != nil {
		return nil, fmt.Errorf("get jav actor gender: %w", err)
	}
	tx := store.conn.WithContext(ctx).
		Table("jav_idol ji").
		Select("ji.id, ji.gender, ji.name, ji.roman_name, ji.chinese_name, ji.height_cm, ji.weight_kg, ji.birth_date, ji.bust, ji.waist, ji.hips, ji.cup, ji.debut_year, ji.retire_year, COALESCE(idol_work_counts.work_count, 0) AS work_count, ji.cover_jav_id, ji.cover_image, COALESCE(NULLIF(cover_jav.code, ''), solo_idols.cover_code) AS cover_code, COALESCE(ji.cover_crop_left, 0.53) AS cover_crop_left, ji.cover_crop_top, COALESCE(favorite_counts.favorite_count, 0) AS favorite_count").
		Joins("LEFT JOIN (?) idol_work_counts ON idol_work_counts.jav_idol_id = ji.id", store.buildVisibleIdolWorkCountQuery(ctx, directoryIDs)).
		Joins("LEFT JOIN (?) solo_idols ON solo_idols.jav_idol_id = ji.id", store.buildVisibleIdolCoverQuery(ctx, directoryIDs, actorGender)).
		Joins("LEFT JOIN jav cover_jav ON cover_jav.id = ji.cover_jav_id").
		Joins("LEFT JOIN (?) favorite_counts ON favorite_counts.jav_idol_id = ji.id", store.buildIdolFavoriteCountQuery(ctx)).
		Where("ji.id = ?", idolID).
		Limit(1).
		Scan(&item)
	if tx.Error != nil {
		return nil, fmt.Errorf("get jav idol summary: %w", tx.Error)
	}
	if tx.RowsAffected == 0 {
		return nil, gorm.ErrRecordNotFound
	}
	items := []JavIdolSummary{item}
	if err := store.attachJavIdolAliases(ctx, items); err != nil {
		return nil, err
	}
	if err := store.attachJavIdolFirstWork(ctx, items); err != nil {
		return nil, err
	}
	fillIdolRetireAges(items)
	return &items[0], nil
}

// ResolveJavIdols returns lightweight actor labels for URL/filter display.
// gender is optional; the default is female so existing filter chips keep
// resolving only actresses.
func (store *Store) ResolveJavIdols(ctx context.Context, ids []int64, gender ...string) ([]JavIdolSummary, error) {
	cleanIDs := uniqueInt64s(ids)
	if len(cleanIDs) == 0 {
		return []JavIdolSummary{}, nil
	}
	requestedGender := ""
	if len(gender) > 0 {
		requestedGender = gender[0]
	}

	var items []JavIdolSummary
	query := store.conn.WithContext(ctx).
		Table("jav_idol ji")
	query = applyJavIdolGender(query, requestedGender)
	if err := query.
		Select("ji.id, ji.gender, ji.name").
		Where("ji.id IN ?", cleanIDs).
		Order("ji.name").
		Scan(&items).Error; err != nil {
		return nil, fmt.Errorf("resolve jav idols: %w", err)
	}
	if err := store.attachJavIdolAliases(ctx, items); err != nil {
		return nil, err
	}
	return items, nil
}

// ListJavIdolOptions returns all idols for edit selectors.
// ListJavIdolOptions returns actors for edit selectors. When gender is supplied
// only actors of that gender are returned; the default is female so existing
// selectors keep showing only actresses.
func (store *Store) ListJavIdolOptions(ctx context.Context, search string, limit, offset int, directoryIDs []int64, gender ...string) ([]JavIdolSummary, int64, error) {
	if limit <= 0 {
		limit = 100
	}
	if offset < 0 {
		offset = 0
	}
	requestedGender := ""
	if len(gender) > 0 {
		requestedGender = gender[0]
	}

	base := store.conn.WithContext(ctx).Table("jav_idol ji")
	base = applyJavIdolGender(base, requestedGender)
	base = applyJavIdolSearch(base, search)
	if requestedGender == models.ActorGenderMale {
		// Hide male actors with zero visible works everywhere, including counts.
		base = base.
			Joins("LEFT JOIN (?) idol_work_counts ON idol_work_counts.jav_idol_id = ji.id", store.buildVisibleIdolWorkCountQuery(ctx, directoryIDs)).
			Where("COALESCE(idol_work_counts.work_count, 0) > 0")
	}

	var total int64
	if err := base.Count(&total).Error; err != nil {
		return nil, 0, fmt.Errorf("count jav idol options: %w", err)
	}

	var items []JavIdolSummary
	// Male actor pickers list the most-prolific actors first, matching /jav/actors;
	// female idol options keep their alphabetical order.
	optionsOrder := "ji.name ASC, ji.id ASC"
	if requestedGender == models.ActorGenderMale {
		optionsOrder = "COALESCE(idol_work_counts.work_count, 0) DESC, ji.name ASC, ji.id ASC"
	}
	itemQuery := base.Select("ji.id, ji.gender, ji.name, ji.roman_name, ji.chinese_name, ji.height_cm, ji.weight_kg, ji.birth_date, ji.bust, ji.waist, ji.hips, ji.cup, ji.debut_year, ji.retire_year, COALESCE(idol_work_counts.work_count, 0) AS work_count, COALESCE(ji.cover_crop_left, 0.53) AS cover_crop_left, ji.cover_crop_top")
	if requestedGender != models.ActorGenderMale {
		itemQuery = itemQuery.Joins("LEFT JOIN (?) idol_work_counts ON idol_work_counts.jav_idol_id = ji.id", store.buildVisibleIdolWorkCountQuery(ctx, directoryIDs))
	}
	if err := itemQuery.
		Order(optionsOrder).
		Limit(limit).
		Offset(offset).
		Scan(&items).Error; err != nil {
		return nil, 0, fmt.Errorf("list jav idol options: %w", err)
	}
	if err := store.attachJavIdolAliases(ctx, items); err != nil {
		return nil, 0, err
	}
	if err := store.attachJavIdolFirstWork(ctx, items); err != nil {
		return nil, 0, err
	}
	fillIdolRetireAges(items)

	return items, total, nil
}

// ListJavIdols returns actors of one gender ordered by selected sort with
// pagination. JavIdolFilters.Gender selects the gender (empty = female).
func (store *Store) ListJavIdols(ctx context.Context, search, sort string, limit, offset int, directoryIDs []int64, favoriteGroupID int64, filterOptions ...JavIdolFilters) ([]JavIdolSummary, int64, error) {
	if limit <= 0 {
		limit = 100
	}
	if offset < 0 {
		offset = 0
	}
	sort = strings.ToLower(strings.TrimSpace(sort))
	filters := JavIdolFilters{}
	if len(filterOptions) > 0 {
		filters = filterOptions[0]
	}
	filters.Gender = models.NormalizeActorGender(filters.Gender)
	// Male actors are managed manually and must remain visible even before they
	// are linked to a work, so they use a LEFT JOIN based query.
	if filters.Gender == models.ActorGenderMale {
		return store.listMaleJavIdols(ctx, search, sort, limit, offset, directoryIDs, favoriteGroupID, filters)
	}
	filterDate := time.Now().UTC()
	coverSet := store.buildVisibleIdolCoverQuery(ctx, directoryIDs, filters.Gender)
	if filters.SoloOnly {
		coverSet = store.buildVisibleSoloIdolCoverQuery(ctx, directoryIDs, filters.Gender)
	}
	workCounts := store.buildVisibleIdolWorkCountQuery(ctx, directoryIDs)

	countBase := store.conn.WithContext(ctx).
		Table("jav_idol ji")
	if filters.SoloOnly {
		countBase = countBase.Joins("JOIN (?) solo_idols ON solo_idols.jav_idol_id = ji.id", coverSet)
	}
	countBase = applyJavIdolGender(countBase, filters.Gender)
	if favoriteGroupID > 0 {
		countBase = countBase.Joins("JOIN jav_favorite_map jifm_filter ON jifm_filter.entity_id = ji.id AND jifm_filter.entity_type = ? AND jifm_filter.jav_favorite_group_id = ?", JavFavoriteEntityIdol, favoriteGroupID)
	}
	countBase = applyJavIdolSearch(countBase, search)
	countBase = applyJavIdolFilters(countBase, filters, filterDate)

	var total int64
	if err := countBase.Count(&total).Error; err != nil {
		return nil, 0, fmt.Errorf("count jav idols: %w", err)
	}

	var items []JavIdolSummary
	useFavoriteOrder := favoriteGroupID > 0 && (sort == "" || sort == "favorite_order" || sort == "favorite" || sort == "manual_order")
	order := javIdolSortOrder(sort, useFavoriteOrder)
	base := store.conn.WithContext(ctx).
		Table("jav_idol ji").
		Joins("LEFT JOIN (?) solo_idols ON solo_idols.jav_idol_id = ji.id", coverSet).
		Joins("LEFT JOIN (?) idol_work_counts ON idol_work_counts.jav_idol_id = ji.id", workCounts).
		Joins("LEFT JOIN (?) favorite_counts ON favorite_counts.jav_idol_id = ji.id", store.buildIdolFavoriteCountQuery(ctx))
	if filters.SoloOnly {
		base = base.Where("solo_idols.jav_idol_id IS NOT NULL")
	}
	base = applyJavIdolGender(base, filters.Gender)
	if favoriteGroupID > 0 {
		base = base.Joins("JOIN jav_favorite_map jifm_filter ON jifm_filter.entity_id = ji.id AND jifm_filter.entity_type = ? AND jifm_filter.jav_favorite_group_id = ?", JavFavoriteEntityIdol, favoriteGroupID)
	}
	base = applyJavIdolSearch(base, search)
	base = applyJavIdolFilters(base, filters, filterDate)
	if err := base.
		Joins("LEFT JOIN jav cover_jav ON cover_jav.id = ji.cover_jav_id").
		Select("ji.id, ji.gender, ji.name, ji.roman_name, ji.chinese_name, ji.height_cm, ji.weight_kg, ji.birth_date, ji.bust, ji.waist, ji.hips, ji.cup, ji.debut_year, ji.retire_year, COALESCE(idol_work_counts.work_count, 0) AS work_count, ji.cover_jav_id, ji.cover_image, COALESCE(NULLIF(cover_jav.code, ''), solo_idols.cover_code) AS cover_code, COALESCE(ji.cover_crop_left, 0.53) AS cover_crop_left, ji.cover_crop_top, COALESCE(favorite_counts.favorite_count, 0) AS favorite_count").
		Group("ji.id, ji.gender, ji.name, ji.roman_name, ji.chinese_name, ji.height_cm, ji.weight_kg, ji.birth_date, ji.bust, ji.waist, ji.hips, ji.cup, ji.debut_year, ji.retire_year, ji.cover_jav_id, ji.cover_image, cover_jav.code, ji.cover_crop_left, ji.cover_crop_top, solo_idols.cover_code, idol_work_counts.work_count, favorite_counts.favorite_count").
		Order(order).
		Limit(limit).
		Offset(offset).
		Scan(&items).Error; err != nil {
		return nil, 0, fmt.Errorf("list jav idols: %w", err)
	}
	if err := store.attachJavIdolAliases(ctx, items); err != nil {
		return nil, 0, err
	}
	if err := store.attachJavIdolFirstWork(ctx, items); err != nil {
		return nil, 0, err
	}
	fillIdolRetireAges(items)

	return items, total, nil
}

// javIdolSortOrder maps a list sort key to SQL. It is shared by the female and
// male lists so both pages keep identical sorting behaviour.
func javIdolSortOrder(sort string, useFavoriteOrder bool) string {
	if useFavoriteOrder {
		return "jifm_filter.sort_order ASC, ji.name ASC, ji.id ASC"
	}
	order := "work_count DESC, ji.name ASC"
	switch sort {
	case "recent", "recent_desc", "added", "created", "created_at":
		order = "ji.created_at DESC, ji.id DESC"
	case "recent_asc", "added_asc", "created_asc", "created_at_asc":
		order = "ji.created_at ASC, ji.id ASC"
	case "birth", "birth_date", "age", "birth_desc", "birth_date_desc", "age_asc":
		order = "ji.birth_date IS NULL, ji.birth_date DESC, ji.name ASC"
	case "birth_asc", "birth_date_asc", "age_desc":
		order = "ji.birth_date IS NULL, ji.birth_date ASC, ji.name ASC"
	case "height", "height_asc":
		order = "ji.height_cm IS NULL, ji.height_cm ASC, ji.name ASC"
	case "height_desc":
		order = "ji.height_cm IS NULL, ji.height_cm DESC, ji.name ASC"
	case "bust", "bust_desc":
		order = "ji.bust IS NULL, ji.bust DESC, ji.name ASC"
	case "bust_asc":
		order = "ji.bust IS NULL, ji.bust ASC, ji.name ASC"
	case "hips", "hip", "hips_desc", "hip_desc":
		order = "ji.hips IS NULL, ji.hips DESC, ji.name ASC"
	case "hips_asc", "hip_asc":
		order = "ji.hips IS NULL, ji.hips ASC, ji.name ASC"
	case "waist", "waist_asc":
		order = "ji.waist IS NULL, ji.waist ASC, ji.name ASC"
	case "waist_desc":
		order = "ji.waist IS NULL, ji.waist DESC, ji.name ASC"
	case "measurements", "measure", "bwh":
		order = "ji.bust IS NULL, ji.bust DESC, ji.hips IS NULL, ji.hips DESC, ji.waist IS NULL, ji.waist ASC, ji.name ASC"
	case "cup", "cup_desc":
		order = "ji.cup IS NULL, ji.cup DESC, ji.name ASC"
	case "cup_asc":
		order = "ji.cup IS NULL, ji.cup ASC, ji.name ASC"
	case "first_work_age", "first_age", "first_work_age_asc":
		order = firstWorkAgeOrder(defaultWorkLibraryClause()) + " ASC, ji.name ASC"
	case "first_work_age_desc", "first_age_desc":
		order = firstWorkAgeOrder(defaultWorkLibraryClause()) + " DESC, ji.name ASC"
	case "last_work_age", "last_age", "last_work_age_asc":
		order = lastWorkAgeOrder(defaultWorkLibraryClause()) + " ASC, ji.name ASC"
	case "last_work_age_desc", "last_age_desc":
		order = lastWorkAgeOrder(defaultWorkLibraryClause()) + " DESC, ji.name ASC"
	case "work_asc", "work_count_asc", "count_asc":
		order = "work_count ASC, ji.name ASC"
	case "work", "work_desc", "work_count", "work_count_desc", "count", "count_desc", "":
		// default order
	default:
		// ignore unknown values
	}
	return order
}

// listMaleJavIdols lists manually managed male actors who have at least one
// visible work. Actors with zero works are hidden from the male actor UI.
func (store *Store) listMaleJavIdols(ctx context.Context, search, sort string, limit, offset int, directoryIDs []int64, favoriteGroupID int64, filters JavIdolFilters) ([]JavIdolSummary, int64, error) {
	filterDate := time.Now().UTC()
	workCountQuery := store.buildVisibleIdolWorkCountQuery(ctx, directoryIDs)
	countBase := store.conn.WithContext(ctx).
		Table("jav_idol ji").
		Joins("LEFT JOIN (?) work_counts ON work_counts.jav_idol_id = ji.id", workCountQuery).
		Where("ji.gender = ?", models.ActorGenderMale).
		Where("COALESCE(work_counts.work_count, 0) > 0")
	if favoriteGroupID > 0 {
		countBase = countBase.Joins("JOIN jav_favorite_map jifm_filter ON jifm_filter.entity_id = ji.id AND jifm_filter.entity_type = ? AND jifm_filter.jav_favorite_group_id = ?", JavFavoriteEntityIdol, favoriteGroupID)
	}
	countBase = applyJavIdolSearch(countBase, search)
	countBase = applyJavIdolFilters(countBase, filters, filterDate)

	var total int64
	if err := countBase.Count(&total).Error; err != nil {
		return nil, 0, fmt.Errorf("count male actors: %w", err)
	}

	useFavoriteOrder := favoriteGroupID > 0 && (sort == "" || sort == "favorite_order" || sort == "favorite" || sort == "manual_order")
	order := javIdolSortOrder(sort, useFavoriteOrder)
	base := store.conn.WithContext(ctx).
		Table("jav_idol ji").
		Joins("LEFT JOIN (?) work_counts ON work_counts.jav_idol_id = ji.id", workCountQuery).
		Joins("LEFT JOIN (?) solo_idols ON solo_idols.jav_idol_id = ji.id", store.buildVisibleIdolCoverQuery(ctx, directoryIDs, models.ActorGenderMale)).
		Joins("LEFT JOIN (?) favorite_counts ON favorite_counts.jav_idol_id = ji.id", store.buildIdolFavoriteCountQuery(ctx)).
		Joins("LEFT JOIN jav cover_jav ON cover_jav.id = ji.cover_jav_id").
		Where("ji.gender = ?", models.ActorGenderMale).
		Where("COALESCE(work_counts.work_count, 0) > 0")
	if favoriteGroupID > 0 {
		base = base.Joins("JOIN jav_favorite_map jifm_filter ON jifm_filter.entity_id = ji.id AND jifm_filter.entity_type = ? AND jifm_filter.jav_favorite_group_id = ?", JavFavoriteEntityIdol, favoriteGroupID)
	}
	base = applyJavIdolSearch(base, search)
	base = applyJavIdolFilters(base, filters, filterDate)

	var items []JavIdolSummary
	if err := base.
		Select("ji.id, ji.gender, ji.name, ji.roman_name, ji.chinese_name, ji.height_cm, ji.weight_kg, ji.birth_date, ji.bust, ji.waist, ji.hips, ji.cup, ji.debut_year, ji.retire_year, COALESCE(work_counts.work_count, 0) AS work_count, ji.cover_jav_id, ji.cover_image, COALESCE(NULLIF(cover_jav.code, ''), solo_idols.cover_code) AS cover_code, COALESCE(ji.cover_crop_left, 0.53) AS cover_crop_left, ji.cover_crop_top, COALESCE(favorite_counts.favorite_count, 0) AS favorite_count").
		Order(order).
		Limit(limit).
		Offset(offset).
		Scan(&items).Error; err != nil {
		return nil, 0, fmt.Errorf("list male actors: %w", err)
	}
	if err := store.attachJavIdolAliases(ctx, items); err != nil {
		return nil, 0, err
	}
	if err := store.attachJavIdolFirstWork(ctx, items); err != nil {
		return nil, 0, err
	}
	fillIdolRetireAges(items)
	return items, total, nil
}

func applyJavIdolFilters(q *gorm.DB, filters JavIdolFilters, now time.Time) *gorm.DB {
	q = applyJavIdolIntRange(q, "ji.height_cm", filters.Height)
	q = applyJavIdolIntRange(q, "ji.cup", filters.Cup)
	q = applyJavIdolIntRange(q, "ji.bust", filters.Bust)
	q = applyJavIdolIntRange(q, "ji.waist", filters.Waist)
	q = applyJavIdolIntRange(q, "ji.hips", filters.Hips)
	// The age filter is about the works, not about today. A selection matches
	// whenever the actress's own span (oldest work .. newest work) overlaps it:
	// someone shot between 19 and 25 belongs to 18-20 as well as to -25.
	if filters.Age.Min != nil {
		q = q.Where(lastWorkAgeExpr(defaultWorkLibraryClause())+" >= ?", *filters.Age.Min)
	}
	if filters.Age.Max != nil {
		q = q.Where(firstWorkAgeExpr(defaultWorkLibraryClause())+" <= ?", *filters.Age.Max)
	}
	if filters.Retired != nil {
		if *filters.Retired {
			q = q.Where("ji.retire_year IS NOT NULL")
		} else {
			q = q.Where("ji.retire_year IS NULL")
		}
	}
	if filters.FavoriteOnly {
		q = q.Where("EXISTS (SELECT 1 FROM jav_favorite_map f WHERE f.entity_type = ? AND f.entity_id = ji.id)", JavFavoriteEntityIdol)
	}
	if filters.FavoriteExclude {
		q = q.Where("NOT EXISTS (SELECT 1 FROM jav_favorite_map f WHERE f.entity_type = ? AND f.entity_id = ji.id)", JavFavoriteEntityIdol)
	}
	return q
}

func applyJavIdolIntRange(q *gorm.DB, column string, value JavIdolIntRange) *gorm.DB {
	if value.Min != nil {
		q = q.Where(column+" >= ?", *value.Min)
	}
	if value.Max != nil {
		q = q.Where(column+" <= ?", *value.Max)
	}
	return q
}

func (store *Store) attachJavIdolAliases(ctx context.Context, items []JavIdolSummary) error {
	if len(items) == 0 {
		return nil
	}
	ids := make([]int64, 0, len(items))
	indexByID := make(map[int64]int, len(items))
	for i, item := range items {
		if item.ID > 0 {
			ids = append(ids, item.ID)
			indexByID[item.ID] = i
		}
	}
	if len(ids) == 0 {
		return nil
	}
	var rows []struct {
		JavIdolID int64  `gorm:"column:jav_idol_id"`
		Alias     string `gorm:"column:alias"`
	}
	if err := store.conn.WithContext(ctx).
		Model(&models.JavIdolAlias{}).
		Select("jav_idol_id, alias").
		Where("jav_idol_id IN ?", ids).
		Order("alias ASC").
		Scan(&rows).Error; err != nil {
		return fmt.Errorf("load jav idol aliases: %w", err)
	}
	for _, row := range rows {
		index, ok := indexByID[row.JavIdolID]
		if !ok {
			continue
		}
		alias := strings.TrimSpace(row.Alias)
		if alias != "" {
			items[index].Aliases = append(items[index].Aliases, alias)
		}
	}
	return nil
}

// JavActorConflictKind explains which value of an actor profile collides with
// another actor of the same gender.
type JavActorConflictKind string

const (
	// JavActorConflictName means the new name is already used by another actor.
	JavActorConflictName JavActorConflictKind = "name"
	// JavActorConflictAliasOfName means an alias equals another actor's name.
	JavActorConflictAliasOfName JavActorConflictKind = "alias_of_name"
	// JavActorConflictAliasOfAlias means an alias is already used by another actor.
	JavActorConflictAliasOfAlias JavActorConflictKind = "alias_of_alias"
)

// ErrJavActorNameEmpty reports a blank actor name.
var ErrJavActorNameEmpty = errors.New("jav actor name cannot be empty")

// JavActorConflictError carries the actor that already owns a name or alias so
// the API can tell the user exactly who the conflicting record is.
type JavActorConflictError struct {
	Kind      JavActorConflictKind
	Value     string
	OtherID   int64
	OtherName string
	Gender    string
}

func (err *JavActorConflictError) Error() string {
	return fmt.Sprintf(
		"jav actor %s conflict: %q is already used by actor %d (%s)",
		err.Kind,
		err.Value,
		err.OtherID,
		err.OtherName,
	)
}

func newJavActorConflict(kind JavActorConflictKind, value string, other models.JavIdol) error {
	return &JavActorConflictError{
		Kind:      kind,
		Value:     strings.TrimSpace(value),
		OtherID:   other.ID,
		OtherName: javActorConflictLabel(other),
		Gender:    other.Gender,
	}
}

// javActorConflictLabel renders the conflicting actor the way the UI shows it:
// display name first, with the roman spelling as a hint when present.
func javActorConflictLabel(actor models.JavIdol) string {
	name := strings.TrimSpace(actor.Name)
	hint := strings.TrimSpace(actor.RomanName)
	if hint != "" && hint != name {
		return fmt.Sprintf("%s / %s", name, hint)
	}
	return name
}

// UpdateJavIdol updates editable idol profile fields and replaces aliases.
func (store *Store) UpdateJavIdol(ctx context.Context, idolID int64, input JavIdolUpdateInput, directoryIDs []int64) (*JavIdolSummary, error) {
	if idolID <= 0 {
		return nil, errors.New("idol id must be positive")
	}
	input.Name = strings.TrimSpace(input.Name)
	if input.Name == "" {
		return nil, ErrJavActorNameEmpty
	}

	if err := store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var existing models.JavIdol
		if err := tx.Where("id = ?", idolID).First(&existing).Error; err != nil {
			return fmt.Errorf("find jav idol: %w", err)
		}
		// A male endpoint must not be able to edit a female actor and vice versa.
		if input.ExpectedGender != "" && existing.Gender != input.ExpectedGender {
			return fmt.Errorf("actor %d belongs to gender %q, not %q", idolID, existing.Gender, input.ExpectedGender)
		}

		var nameConflict models.JavIdol
		nameErr := tx.
			Select("id", "name", "roman_name", "gender").
			Where("id <> ? AND name = ? AND gender = ?", idolID, input.Name, existing.Gender).
			First(&nameConflict).Error
		if nameErr == nil {
			return newJavActorConflict(JavActorConflictName, input.Name, nameConflict)
		}
		if !errors.Is(nameErr, gorm.ErrRecordNotFound) {
			return fmt.Errorf("check jav idol name: %w", nameErr)
		}

		// 只排除「名称」本身：日文名/罗马音/中文名可以同时作为别名存在。
		// 否则把主名改成新艺名后，旧名（还留在日文字段里）就加不进别名了。
		aliases := normalizeJavIdolAliases(input.Aliases, input.Name)
		if err := validateJavIdolAliasesTx(tx, idolID, existing.Gender, aliases); err != nil {
			return err
		}

		updates := map[string]any{
			"name":         input.Name,
			"roman_name":   strings.TrimSpace(input.RomanName),
			"chinese_name": strings.TrimSpace(input.ChineseName),
			"height_cm":    input.HeightCM,
			"weight_kg":    input.WeightKG,
			"birth_date":   input.BirthDate,
			"bust":         input.Bust,
			"waist":        input.Waist,
			"hips":         input.Hips,
			"cup":          input.Cup,
		}
		if input.DebutYear != nil {
			if *input.DebutYear > 0 {
				updates["debut_year"] = *input.DebutYear
			} else {
				updates["debut_year"] = nil
			}
		}
		if input.RetireYear != nil {
			if *input.RetireYear > 0 {
				updates["retire_year"] = *input.RetireYear
			} else {
				updates["retire_year"] = nil
			}
		}
		if err := tx.Model(&models.JavIdol{}).Where("id = ?", idolID).Updates(updates).Error; err != nil {
			return fmt.Errorf("update jav idol: %w", err)
		}
		if err := replaceJavIdolAliasesTx(tx, idolID, aliases); err != nil {
			return err
		}
		return nil
	}); err != nil {
		return nil, err
	}

	return store.GetJavIdolSummary(ctx, idolID, directoryIDs)
}

func normalizeJavIdolAliases(values []string, ownNames ...string) []string {
	excluded := make(map[string]bool, len(ownNames))
	for _, ownName := range ownNames {
		ownName = strings.TrimSpace(ownName)
		if ownName != "" {
			excluded[javIdolAliasKey(ownName)] = true
		}
	}
	seen := map[string]bool{}
	aliases := make([]string, 0, len(values))
	for _, value := range values {
		alias := strings.TrimSpace(value)
		if alias == "" {
			continue
		}
		if !LooksLikeJavIdolAlias(alias) {
			continue
		}
		key := javIdolAliasKey(alias)
		if excluded[key] || seen[key] {
			continue
		}
		seen[key] = true
		aliases = append(aliases, alias)
	}
	return aliases
}

func javIdolAliasKey(value string) string {
	return strings.TrimSpace(value)
}

func validateJavIdolAliasesTx(tx *gorm.DB, idolID int64, gender string, aliases []string) error {
	if len(aliases) == 0 {
		return nil
	}
	// Names and aliases are scoped by gender so a male and a female actor may
	// share the same name or alias without blocking each other. Each conflict
	// reports the actor that already owns the value so the caller can name it.
	for _, alias := range aliases {
		var ownerByName models.JavIdol
		err := tx.
			Select("id", "name", "roman_name", "gender").
			Where("id <> ? AND name = ? AND gender = ?", idolID, alias, gender).
			First(&ownerByName).Error
		if err == nil {
			return newJavActorConflict(JavActorConflictAliasOfName, alias, ownerByName)
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return fmt.Errorf("check jav idol alias names: %w", err)
		}

		var ownerByAlias models.JavIdol
		err = tx.
			Select("jav_idol.*").
			Joins("JOIN jav_idol_alias AS jia ON jia.jav_idol_id = jav_idol.id").
			Where("jia.jav_idol_id <> ? AND jia.alias = ? AND jav_idol.gender = ?", idolID, alias, gender).
			First(&ownerByAlias).Error
		if err == nil {
			return newJavActorConflict(JavActorConflictAliasOfAlias, alias, ownerByAlias)
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return fmt.Errorf("check jav idol aliases: %w", err)
		}
	}
	return nil
}

// maxAliasRunes caps an alias at a realistic stage name. Scrapers sometimes
// hand back a whole title as the actor name, which used to land in
// jav_idol_alias ("内緒でエグい接客してくれた美人CA...").
const maxAliasRunes = 12

// LooksLikeJavIdolAlias reports whether value can plausibly be a stage name.
// The rules live in util so the scrapers and the preview payload apply exactly
// the same judgement.
func LooksLikeJavIdolAlias(value string) bool {
	return util.LooksLikeActorAlias(value)
}

func replaceJavIdolAliasesTx(tx *gorm.DB, idolID int64, aliases []string) error {
	if err := tx.Where("jav_idol_id = ?", idolID).Delete(&models.JavIdolAlias{}).Error; err != nil {
		return fmt.Errorf("delete jav idol aliases: %w", err)
	}
	if len(aliases) == 0 {
		return nil
	}
	now := time.Now()
	rows := make([]models.JavIdolAlias, 0, len(aliases))
	seen := make(map[string]bool, len(aliases))
	for _, alias := range aliases {
		alias = strings.TrimSpace(alias)
		if !LooksLikeJavIdolAlias(alias) || seen[alias] {
			continue
		}
		seen[alias] = true
		rows = append(rows, models.JavIdolAlias{
			JavIdolID: idolID,
			Alias:     alias,
			CreatedAt: now,
		})
	}
	// Every candidate can be filtered out (the profile repeated the primary
	// name, or the scraper returned a title); GORM rejects an empty Create.
	if len(rows) == 0 {
		return nil
	}
	if err := tx.Create(&rows).Error; err != nil {
		return fmt.Errorf("create jav idol aliases: %w", err)
	}
	return nil
}

// ListIdolCoverCodes returns a prioritized list of codes for an idol, preferring solo works first.
func (store *Store) ListIdolCoverCodes(ctx context.Context, idolID int64, directoryIDs []int64) ([]string, error) {
	var codes []string
	sub := store.conn.WithContext(ctx).
		Table("jav_idol_map").
		Select("jav_id, COUNT(*) as c").
		Group("jav_id")

	query := store.conn.WithContext(ctx).
		Table("jav_idol_map jim").
		Select("j.code, CASE WHEN s.c = 1 THEN 1 ELSE 0 END as solo").
		Joins("JOIN jav j ON j.id = jim.jav_id").
		Joins("JOIN video_location vl ON vl.jav_id = j.id").
		Joins("JOIN directory d ON d.id = vl.directory_id").
		Joins("LEFT JOIN (?) s ON s.jav_id = jim.jav_id", sub).
		Where("jim.jav_idol_id = ?", idolID).
		Where(activeDirectoryWhereSQL("d"))
	query = applyDirectoryFilter(query, "vl", directoryIDs)
	rows, err := query.
		Group("j.code, solo").
		Order("solo DESC, j.code").
		Rows()
	if err != nil {
		return nil, fmt.Errorf("list idol codes: %w", err)
	}
	defer rows.Close()

	for rows.Next() {
		var code string
		var solo int
		if err := rows.Scan(&code, &solo); err != nil {
			return nil, fmt.Errorf("scan idol codes: %w", err)
		}
		code = strings.TrimSpace(code)
		if code != "" {
			codes = append(codes, code)
		}
	}
	return codes, nil
}

// ListIdolCoverOptions returns visible works that can be selected as an idol cover.
func (store *Store) ListIdolCoverOptions(ctx context.Context, idolID int64, directoryIDs []int64) ([]JavIdolCoverOption, error) {
	if idolID <= 0 {
		return nil, errors.New("idol id must be positive")
	}

	sub := store.conn.WithContext(ctx).
		Table("jav_idol_map jim_count").
		Select("jim_count.jav_id, COUNT(*) as c").
		Group("jim_count.jav_id")

	var rows []struct {
		ID      int64
		Code    string
		Title   string
		ZhTitle string
		Solo    int
	}
	query := store.conn.WithContext(ctx).
		Table("jav_idol_map jim").
		Select("j.id, j.code, j.title, j.zh_title, CASE WHEN s.c = 1 THEN 1 ELSE 0 END AS solo").
		Joins("JOIN jav j ON j.id = jim.jav_id").
		Joins("JOIN video_location vl ON vl.jav_id = j.id").
		Joins("JOIN directory d ON d.id = vl.directory_id").
		Joins("LEFT JOIN (?) s ON s.jav_id = jim.jav_id", sub).
		Where("jim.jav_idol_id = ?", idolID).
		Where(activeDirectoryWhereSQL("d"))
	query = applyDirectoryFilter(query, "vl", directoryIDs)
	if err := query.
		Group("j.id, j.code, j.title, j.zh_title, solo").
		Order("solo DESC, j.code ASC").
		Scan(&rows).Error; err != nil {
		return nil, fmt.Errorf("list idol cover options: %w", err)
	}

	options := make([]JavIdolCoverOption, 0, len(rows))
	for _, row := range rows {
		code := strings.TrimSpace(row.Code)
		if row.ID <= 0 || code == "" {
			continue
		}
		options = append(options, JavIdolCoverOption{
			ID:      row.ID,
			Code:    code,
			Title:   strings.TrimSpace(row.Title),
			ZhTitle: strings.TrimSpace(row.ZhTitle),
			Solo:    row.Solo == 1,
		})
	}
	return options, nil
}

// UpdateJavIdolCoverSelection persists a custom idol card cover. javID <= 0 resets to automatic selection.
// cropTop is optional: nil keeps whatever vertical anchor is stored.
func (store *Store) UpdateJavIdolCoverSelection(ctx context.Context, idolID, javID int64, cropLeft float64, cropTop *float64, directoryIDs []int64) (*JavIdolSummary, error) {
	if idolID <= 0 {
		return nil, errors.New("idol id must be positive")
	}
	cropLeft = normalizeCoverCropLeft(cropLeft)

	if err := store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var count int64
		if err := tx.Model(&models.JavIdol{}).Where("id = ?", idolID).Count(&count).Error; err != nil {
			return fmt.Errorf("find jav idol: %w", err)
		}
		if count == 0 {
			return gorm.ErrRecordNotFound
		}

		updates := map[string]any{
			"cover_crop_left": cropLeft,
		}
		if cropTop != nil {
			updates["cover_crop_top"] = normalizeCoverCropTop(*cropTop)
		}
		if javID <= 0 {
			updates["cover_jav_id"] = nil
			// Keep the requested crop position when returning to the automatic
			// cover. The crop applies to whatever cover is displayed, including a
			// manually uploaded one, so it must be editable on its own.
			if err := tx.Model(&models.JavIdol{}).Where("id = ?", idolID).Updates(updates).Error; err != nil {
				return fmt.Errorf("reset jav idol cover selection: %w", err)
			}
			return nil
		}

		visible := tx.Table("jav_idol_map jim").
			Joins("JOIN jav j ON j.id = jim.jav_id").
			Joins("JOIN video_location vl ON vl.jav_id = j.id").
			Joins("JOIN directory d ON d.id = vl.directory_id").
			Where("jim.jav_idol_id = ? AND jim.jav_id = ?", idolID, javID).
			Where(activeDirectoryWhereSQL("d"))
		visible = applyDirectoryFilter(visible, "vl", directoryIDs)
		if err := visible.Count(&count).Error; err != nil {
			return fmt.Errorf("validate idol cover jav: %w", err)
		}
		if count == 0 {
			return errors.New("cover jav is not available for idol")
		}

		updates["cover_jav_id"] = javID
		if err := tx.Model(&models.JavIdol{}).Where("id = ?", idolID).Updates(updates).Error; err != nil {
			return fmt.Errorf("update jav idol cover selection: %w", err)
		}
		return nil
	}); err != nil {
		return nil, err
	}

	return store.GetJavIdolSummary(ctx, idolID, directoryIDs)
}

// SetJavIdolCoverImage points an actor at a locally stored cover file code
// (for example "idol-12"). The cover file lives in the shared JAV cover
// directory, so the existing /jav/:code/cover endpoint serves it unchanged.
// Passing an empty code restores the work-derived cover.
func (store *Store) SetJavIdolCoverImage(ctx context.Context, idolID int64, code string) (*JavIdolSummary, error) {
	if idolID <= 0 {
		return nil, errors.New("idol id must be positive")
	}
	code = strings.TrimSpace(code)

	res := store.conn.WithContext(ctx).
		Model(&models.JavIdol{}).
		Where("id = ?", idolID).
		Update("cover_image", code)
	if res.Error != nil {
		return nil, fmt.Errorf("update jav idol cover image: %w", res.Error)
	}
	if res.RowsAffected == 0 {
		return nil, gorm.ErrRecordNotFound
	}
	return store.GetJavIdolSummary(ctx, idolID, nil)
}

func normalizeCoverCropLeft(value float64) float64 {
	if value < 0 || !isFiniteFloat(value) {
		return 0
	}
	if value > 1 {
		return 1
	}
	return value
}

func normalizeCoverCropTop(value float64) float64 {
	if value < 0 || !isFiniteFloat(value) {
		return 0
	}
	if value > 1 {
		return 1
	}
	return value
}

func isFiniteFloat(value float64) bool {
	return !math.IsNaN(value) && !math.IsInf(value, 0)
}

// FindIdolSoloCode returns one solo work code for the idol, when available.
func (store *Store) FindIdolSoloCode(ctx context.Context, idolID int64) (string, error) {
	if idolID == 0 {
		return "", errors.New("idol id cannot be zero")
	}
	sub := store.conn.WithContext(ctx).
		Table("jav_idol_map jim_count").
		Select("jim_count.jav_id, COUNT(*) as c").
		Group("jav_id")

	var codes []string
	if err := store.conn.WithContext(ctx).
		Table("jav_idol_map jim").
		Select("j.code").
		Joins("JOIN jav j ON j.id = jim.jav_id").
		Joins("JOIN video_location vl ON vl.jav_id = j.id").
		Joins("JOIN directory d ON d.id = vl.directory_id").
		Joins("LEFT JOIN (?) s ON s.jav_id = jim.jav_id", sub).
		Where("jim.jav_idol_id = ?", idolID).
		Where("s.c = 1").
		Where(activeDirectoryWhereSQL("d")).
		Group("j.code").
		Order("RANDOM()").
		Limit(1).
		Pluck("j.code", &codes).Error; err != nil {
		return "", fmt.Errorf("find idol solo code: %w", err)
	}
	if len(codes) == 0 {
		return "", nil
	}
	return strings.TrimSpace(codes[0]), nil
}

// ListIdolsMissingProfile returns idols with incomplete profiles plus the
// alias names the profile lookup may also try.
func (store *Store) ListIdolsMissingProfile(ctx context.Context) ([]JavIdolSummary, error) {
	var idols []JavIdolSummary
	soloIdols := store.buildVisibleSoloIdolCoverQuery(ctx, nil, models.ActorGenderFemale)
	if err := store.conn.WithContext(ctx).
		Model(&models.JavIdol{}).
		Select(`jav_idol.id, jav_idol.name, solo_idols.cover_code,
			jav_idol.roman_name, jav_idol.chinese_name, jav_idol.height_cm,
			jav_idol.birth_date, jav_idol.bust, jav_idol.waist, jav_idol.hips, jav_idol.cup`).
		Joins("JOIN (?) visible ON visible.jav_idol_id = jav_idol.id", store.buildVisibleIdolWorkCountQuery(ctx, nil)).
		Joins("LEFT JOIN (?) solo_idols ON solo_idols.jav_idol_id = jav_idol.id", soloIdols).
		Where("jav_idol.gender = ?", models.ActorGenderFemale).
		Where(`
(
  roman_name IS NULL OR roman_name = '' OR
  chinese_name IS NULL OR chinese_name = '' OR
  height_cm IS NULL OR
  birth_date IS NULL OR
  bust IS NULL OR
  waist IS NULL OR
  hips IS NULL OR
  cup IS NULL
)`).
		Order("solo_idols.cover_code IS NULL, RANDOM()").
		Find(&idols).Error; err != nil {
		return nil, fmt.Errorf("list idols missing profile: %w", err)
	}
	if err := store.attachJavIdolAliases(ctx, idols); err != nil {
		return nil, err
	}
	return idols, nil
}

// UpdateIdolProfile updates missing idol profile fields with fetched info.
func (store *Store) UpdateIdolProfile(ctx context.Context, idolID int64, info *metadata.ActressInfo) (bool, error) {
	if idolID == 0 {
		return false, errors.New("idol id cannot be zero")
	}
	if info == nil {
		return false, errors.New("actress info is nil")
	}
	var idol models.JavIdol
	if err := store.conn.WithContext(ctx).Where("id = ?", idolID).First(&idol).Error; err != nil {
		return false, fmt.Errorf("get idol profile: %w", err)
	}

	updates := make(map[string]any)
	addTextUpdate := func(column, current, value string) {
		value = strings.TrimSpace(value)
		if value == "" || strings.TrimSpace(current) != "" {
			return
		}
		updates[column] = value
	}
	addIntUpdate := func(column string, current *int, value int) {
		if value <= 0 || current != nil {
			return
		}
		updates[column] = value
	}

	addTextUpdate("roman_name", idol.RomanName, info.RomanName)
	addTextUpdate("chinese_name", idol.ChineseName, info.ChineseName)
	addIntUpdate("height_cm", idol.HeightCM, info.HeightCM)
	if info.BirthDate > 0 && idol.BirthDate == nil {
		updates["birth_date"] = time.Unix(int64(info.BirthDate), 0).UTC()
	}
	addIntUpdate("bust", idol.Bust, info.Bust)
	addIntUpdate("waist", idol.Waist, info.Waist)
	addIntUpdate("hips", idol.Hips, info.Hips)
	addIntUpdate("cup", idol.Cup, info.Cup)
	addIntUpdate("debut_year", idol.DebutYear, info.DebutYear)
	// The retire year can move (a profile written while she was active gains an
	// end year later), so a newer non-zero value always wins.
	if info.RetireYear > 0 && (idol.RetireYear == nil || *idol.RetireYear != info.RetireYear) {
		updates["retire_year"] = info.RetireYear
	}
	if info.DebutYear > 0 || info.RetireYear > 0 {
		updates["career_checked_at"] = time.Now().UTC()
	}

	if len(updates) == 0 && strings.TrimSpace(info.JapaneseName) == "" {
		return false, nil
	}
	updated := false
	err := store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if len(updates) > 0 {
			res := tx.Model(&models.JavIdol{}).
				Where("id = ?", idolID).
				Updates(updates)
			if res.Error != nil {
				return fmt.Errorf("update idol profile: %w", res.Error)
			}
			updated = res.RowsAffected > 0
		}
		// The provider's spelling has no column of its own any more; keep it
		// searchable as an alias without taking another idol's name.
		alias := strings.TrimSpace(info.JapaneseName)
		if alias == "" {
			return nil
		}
		res := tx.Exec(`INSERT INTO jav_idol_alias (jav_idol_id, alias, created_at)
            SELECT id, ?, CURRENT_TIMESTAMP FROM jav_idol
            WHERE id = ? AND ? NOT IN (coalesce(roman_name,''), coalesce(chinese_name,''))
            AND NOT EXISTS (SELECT 1 FROM jav_idol WHERE name = ?)
            ON CONFLICT(alias) DO NOTHING`, alias, idolID, alias, alias)
		if res.Error != nil {
			return fmt.Errorf("add idol profile alias: %w", res.Error)
		}
		updated = updated || res.RowsAffected > 0
		return nil
	})
	if err != nil {
		return false, err
	}
	return updated, nil
}

// ListVideosForJavScan loads fields used by the jav scanner.
func (store *Store) ListVideosForJavScan(ctx context.Context) ([]JavScanVideo, error) {
	var videos []JavScanVideo
	if err := store.videosForJavScanQuery(ctx).
		Order("vl.updated_at DESC, vl.id DESC").
		Find(&videos).Error; err != nil {
		return nil, fmt.Errorf("list videos for jav scan: %w", err)
	}
	return videos, nil
}

// GetVideoForJavScan loads one active video location snapshot for a jav link task.
func (store *Store) GetVideoForJavScan(ctx context.Context, locationID int64) (*JavScanVideo, error) {
	if locationID <= 0 {
		return nil, errors.New("location id cannot be zero")
	}
	var video JavScanVideo
	err := store.videosForJavScanQuery(ctx).
		Where("vl.id = ?", locationID).
		Take(&video).Error
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, nil
		}
		return nil, fmt.Errorf("get video for jav scan: %w", err)
	}
	return &video, nil
}

func (store *Store) videosForJavScanQuery(ctx context.Context) *gorm.DB {
	return store.conn.WithContext(ctx).
		Table("video_location vl").
		Joins("JOIN directory d ON d.id = vl.directory_id").
		Joins("JOIN video v ON v.id = vl.video_id").
		Joins("LEFT JOIN jav j ON j.id = vl.jav_id").
		Where("COALESCE(d.is_delete, 0) = 0").
		Where("COALESCE(d.missing, 0) = 0").
		Select("vl.id AS location_id, vl.video_id, COALESCE(NULLIF(vl.filename, ''), vl.relative_path) AS filename, vl.jav_id, j.code AS jav_code, vl.updated_at, coalesce(CAST(vl.updated_at AS TEXT), '') AS revision, v.duration_sec, v.jav_scrape_override, COALESCE(d.path, '') AS directory_path, COALESCE(vl.relative_path, '') AS relative_path")
}

// GetJavByCode fetches a jav record by code.
func (store *Store) GetJavByCode(ctx context.Context, code string) (*models.Jav, error) {
	var javRec models.Jav
	err := store.conn.WithContext(ctx).Where("code = ?", code).First(&javRec).Error
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, nil
		}
		return nil, fmt.Errorf("get jav by code: %w", err)
	}
	return &javRec, nil
}

// SetVideoLocationJavID links a file location to a jav record, guarding against stale updates when expectedUpdatedAt is provided.
func (store *Store) SetVideoLocationJavID(ctx context.Context, locationID, javID int64, expectedUpdatedAt time.Time) error {
	return setVideoLocationJavIDTx(store.conn.WithContext(ctx), locationID, 0, javID, expectedUpdatedAt)
}

// SetVideoLocationJavIDForVideo links a file location to a jav record while ensuring the location still points at the scanned video.
func (store *Store) SetVideoLocationJavIDForVideo(ctx context.Context, locationID, videoID, javID int64, expectedUpdatedAt time.Time) error {
	return setVideoLocationJavIDTx(store.conn.WithContext(ctx), locationID, videoID, javID, expectedUpdatedAt)
}

// SaveJavInfoAndLinkLocation upserts jav metadata and associates the video location in one transaction.
func (store *Store) SaveJavInfoAndLinkLocation(ctx context.Context, info *metadata.JavInfo, locationID int64, expectedUpdatedAt time.Time) (*models.Jav, error) {
	return store.SaveJavInfoAndLinkLocationForVideo(ctx, info, locationID, 0, expectedUpdatedAt)
}

// SaveJavInfoAndLinkLocationForVideo upserts jav metadata and associates the video location when it still belongs to the scanned video.
func (store *Store) SaveJavInfoAndLinkLocationForVideo(ctx context.Context, info *metadata.JavInfo, locationID, videoID int64, expectedUpdatedAt time.Time) (*models.Jav, error) {
	if info == nil {
		return nil, errors.New("jav info is nil")
	}
	var javRec *models.Jav
	err := store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		rec, err := saveJavInfoTx(tx, info)
		if err != nil {
			return err
		}
		if err := setVideoLocationJavIDTx(tx, locationID, videoID, rec.ID, expectedUpdatedAt); err != nil {
			return err
		}
		javRec = rec
		return nil
	})
	if err != nil {
		return nil, err
	}
	if javRec != nil {
		store.recordAutoScrapeSnapshot(ctx, javRec.ID, info.Code, info)
		store.applyLtxlibTagQuietly(ctx, javRec.ID, javRec.Code)
	}
	return javRec, nil
}

// SaveJavInfoAndLinkVideoLocations upserts jav metadata and associates every location for a video.
func (store *Store) SaveJavInfoAndLinkVideoLocations(ctx context.Context, info *metadata.JavInfo, videoID int64) (*models.Jav, error) {
	if info == nil {
		return nil, errors.New("jav info is nil")
	}
	if videoID <= 0 {
		return nil, errors.New("video id cannot be zero")
	}
	var javRec *models.Jav
	err := store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		rec, err := saveJavInfoTx(tx, info)
		if err != nil {
			return err
		}
		res := tx.Model(&models.VideoLocation{}).
			Where("video_id = ?", videoID).
			UpdateColumn("jav_id", rec.ID)
		if res.Error != nil {
			return fmt.Errorf("link video locations to jav: %w", res.Error)
		}
		if res.RowsAffected == 0 {
			return gorm.ErrRecordNotFound
		}
		javRec = rec
		return nil
	})
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, nil
		}
		return nil, err
	}
	if javRec != nil {
		store.recordAutoScrapeSnapshot(ctx, javRec.ID, info.Code, info)
		store.applyLtxlibTagQuietly(ctx, javRec.ID, javRec.Code)
	}
	return javRec, nil
}

// SaveManualJavInfoAndLinkVideoLocations atomically upserts manually entered JAV
// metadata, records the manual scrape override, and associates every location
// for the video with the resulting JAV record.
func (store *Store) SaveManualJavInfoAndLinkVideoLocations(ctx context.Context, info *metadata.JavInfo, videoID int64) (*models.Jav, error) {
	if info == nil {
		return nil, errors.New("jav info is nil")
	}
	if videoID <= 0 {
		return nil, errors.New("video id cannot be zero")
	}

	var javRec *models.Jav
	err := store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		rec, err := saveJavInfoTx(tx, info)
		if err != nil {
			return err
		}
		res := tx.Model(&models.VideoLocation{}).
			Where("video_id = ?", videoID).
			UpdateColumn("jav_id", rec.ID)
		if res.Error != nil {
			return fmt.Errorf("link video locations to jav: %w", res.Error)
		}
		if res.RowsAffected == 0 {
			return gorm.ErrRecordNotFound
		}
		override := models.JavScrapeOverrideManualPrefix + strings.ToUpper(strings.TrimSpace(info.Code))
		if err := updateVideoJavScrapeOverrideTx(tx, videoID, override); err != nil {
			return err
		}
		javRec = rec
		return nil
	})
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, nil
		}
		return nil, err
	}
	if javRec != nil {
		store.recordAutoScrapeSnapshot(ctx, javRec.ID, info.Code, info)
		store.applyLtxlibTagQuietly(ctx, javRec.ID, javRec.Code)
	}
	return javRec, nil
}

// LinkVideoLocationsToExistingJav atomically records a manual scrape override
// and associates every location for a video with an existing JAV record without
// changing that record's metadata.
func (store *Store) LinkVideoLocationsToExistingJav(ctx context.Context, code string, videoID int64) (*models.Jav, error) {
	code = strings.ToUpper(strings.TrimSpace(code))
	if code == "" {
		return nil, errors.New("jav code is required")
	}
	if videoID <= 0 {
		return nil, errors.New("video id cannot be zero")
	}

	var javRec *models.Jav
	err := store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		rec, err := lockJavByCodeTx(tx, code)
		if err != nil {
			return err
		}
		if rec == nil {
			return nil
		}
		if err := tx.Model(&models.VideoLocation{}).
			Where("video_id = ?", videoID).
			UpdateColumn("jav_id", rec.ID).Error; err != nil {
			return fmt.Errorf("link video locations to existing jav: %w", err)
		}
		override := models.JavScrapeOverrideManualPrefix + code
		if err := updateVideoJavScrapeOverrideTx(tx, videoID, override); err != nil {
			return err
		}
		javRec = rec
		return nil
	})
	if err != nil {
		return nil, err
	}
	return javRec, nil
}

// SaveJavInfo upserts jav metadata without linking it to a video location.
func (store *Store) SaveJavInfo(ctx context.Context, info *metadata.JavInfo) (*models.Jav, error) {
	if info == nil {
		return nil, errors.New("jav info is nil")
	}
	var javRec *models.Jav
	err := store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		rec, err := saveJavInfoTx(tx, info)
		if err != nil {
			return err
		}
		javRec = rec
		return nil
	})
	if err != nil {
		return nil, err
	}
	if javRec != nil {
		store.recordAutoScrapeSnapshot(ctx, javRec.ID, info.Code, info)
		store.applyLtxlibTagQuietly(ctx, javRec.ID, javRec.Code)
	}
	return javRec, nil
}

// DeleteOrphanJavs removes unreferenced metadata only when it has no watch history.
func (store *Store) DeleteOrphanJavs(ctx context.Context) error {
	var orphanIDs []int64
	sub := store.conn.WithContext(ctx).Model(&models.VideoLocation{}).Select("DISTINCT jav_id").Where("jav_id IS NOT NULL")
	if err := store.conn.WithContext(ctx).Model(&models.Jav{}).
		Where("id NOT IN (?) AND watched_ms = 0", sub).
		Pluck("id", &orphanIDs).Error; err != nil {
		return fmt.Errorf("find orphan javs: %w", err)
	}
	if len(orphanIDs) == 0 {
		return nil
	}

	return store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		// Recheck under the transaction's write lock in case a checkpoint arrived.
		eligible := tx.Model(&models.Jav{}).Select("id").Where("id IN ? AND watched_ms = 0", orphanIDs)
		if err := tx.Where("jav_id IN (?)", eligible).Delete(&models.JavTagMap{}).Error; err != nil {
			return fmt.Errorf("delete orphan jav tag maps: %w", err)
		}
		if err := tx.Where("jav_id IN (?)", eligible).Delete(&models.JavIdolMap{}).Error; err != nil {
			return fmt.Errorf("delete orphan jav idol maps: %w", err)
		}
		if err := tx.Where("id IN ? AND watched_ms = 0", orphanIDs).Delete(&models.Jav{}).Error; err != nil {
			return fmt.Errorf("delete orphan javs: %w", err)
		}
		return nil
	})
}

// ListJavCodesForDirectory 返回指定目录中可见视频关联的去重 JAV 番号。
func (store *Store) ListJavCodesForDirectory(ctx context.Context, directoryID int64) ([]string, error) {
	if directoryID <= 0 {
		return nil, errors.New("directory id must be positive")
	}
	var codes []string
	if err := store.conn.WithContext(ctx).
		Table("jav j").
		Joins("JOIN video_location vl ON vl.jav_id = j.id").
		Joins("JOIN directory d ON d.id = vl.directory_id").
		Where("vl.directory_id = ?", directoryID).
		Where(activeDirectoryWhereSQL("d")).
		Where("COALESCE(j.code, '') <> ''").
		Distinct("j.code").
		Order("j.code").
		Pluck("j.code", &codes).Error; err != nil {
		return nil, fmt.Errorf("list jav codes for directory: %w", err)
	}
	return codes, nil
}

// ListJavsNeedingStudioNames returns coded JAVs with no linked studio.
// Only a missing link is enriched: an existing studio is never renamed, and no
// alias or merge is created behind the user's back.
func (store *Store) ListJavsNeedingStudioNames(ctx context.Context) ([]JavEnrichmentItem, error) {
	var items []JavEnrichmentItem
	if err := store.conn.WithContext(ctx).
		Model(&models.Jav{}).
		Select("id, code, studio_id, is_uncensored").
		Where("TRIM(COALESCE(code, '')) <> ''").
		Where("studio_id IS NULL").
		Order("created_at ASC, id ASC").
		Find(&items).Error; err != nil {
		return nil, fmt.Errorf("list javs needing studio names: %w", err)
	}
	return items, nil
}

// ListJavsMissingSeries returns coded JAVs with no series, regardless of censor
// state or internal English-series hints.
func (store *Store) ListJavsMissingSeries(ctx context.Context) ([]JavEnrichmentItem, error) {
	var items []JavEnrichmentItem
	if err := store.conn.WithContext(ctx).
		Model(&models.Jav{}).
		Select("id, code, studio_id, series_id, is_uncensored").
		Where("TRIM(COALESCE(code, '')) <> ''").
		Where("series_id IS NULL").
		Order("created_at ASC, id ASC").
		Find(&items).Error; err != nil {
		return nil, fmt.Errorf("list javs missing series: %w", err)
	}
	return items, nil
}

// ListJavsMissingIdols returns coded JAVs with no idol mappings, regardless of censor state.
func (store *Store) ListJavsMissingIdols(ctx context.Context) ([]JavEnrichmentItem, error) {
	var items []JavEnrichmentItem
	idols := store.conn.WithContext(ctx).
		Table("jav_idol_map jim").Select("1").Where("jim.jav_id = jav.id")
	if err := store.conn.WithContext(ctx).
		Model(&models.Jav{}).
		Select("id, code, studio_id, series_id, is_uncensored").
		Where("TRIM(COALESCE(code, '')) <> ''").
		Where("NOT EXISTS (?)", idols).
		Order("created_at ASC, id ASC").
		Find(&items).Error; err != nil {
		return nil, fmt.Errorf("list javs missing idols: %w", err)
	}
	return items, nil
}

// ListJavsMissingMaleActors returns JAVs without any male actor, newest first,
// so freshly imported works are filled before the older library.
func (store *Store) ListJavsMissingMaleActors(ctx context.Context, limit int) ([]JavEnrichmentItem, error) {
	var items []JavEnrichmentItem
	maleIdols := store.conn.WithContext(ctx).
		Table("jav_idol_map jim").
		Select("1").
		Joins("JOIN jav_idol ji ON ji.id = jim.jav_idol_id").
		Where("jim.jav_id = jav.id AND ji.gender = ?", models.ActorGenderMale)
	// Works whose files are gone (or live in a paused directory) have no card in
	// the library, so attaching actors to them only produced empty "0 works"
	// entries in the actor list.
	visibleWork := store.conn.WithContext(ctx).
		Table("video_location vl").
		Select("1").
		Joins("JOIN directory d ON d.id = vl.directory_id").
		Where("vl.jav_id = jav.id").
		Where(activeDirectoryWhereSQL("d"))
	query := store.conn.WithContext(ctx).
		Model(&models.Jav{}).
		Select("id, code, studio_id, series_id, is_uncensored").
		Where("TRIM(COALESCE(code, '')) <> ''").
		// AV男優まとめ only lists censored works; unknown state counts as censored.
		Where("COALESCE(is_uncensored, 0) = 0").
		Where("EXISTS (?)", visibleWork).
		Where("NOT EXISTS (?)", maleIdols).
		Order("created_at DESC, id DESC")
	if limit > 0 {
		query = query.Limit(limit)
	}
	if err := query.Find(&items).Error; err != nil {
		return nil, fmt.Errorf("list javs missing male actors: %w", err)
	}
	return items, nil
}

// JavHasMaleActors reports whether a JAV already has at least one male actor.
func (store *Store) JavHasMaleActors(ctx context.Context, javID int64) (bool, error) {
	if javID <= 0 {
		return false, errors.New("jav id must be positive")
	}
	var count int64
	if err := store.conn.WithContext(ctx).
		Table("jav_idol_map jim").
		Joins("JOIN jav_idol ji ON ji.id = jim.jav_idol_id").
		Where("jim.jav_id = ? AND ji.gender = ?", javID, models.ActorGenderMale).
		Count(&count).Error; err != nil {
		return false, fmt.Errorf("count jav male actors: %w", err)
	}
	return count > 0, nil
}

// AppendJavMaleActors links male actors to a JAV, creating missing male actor
// records. Female idols already linked to the work are left untouched.
// KnownFemaleIdolNames reports which of the given names already exist as female
// idols, so a cast list without gender labels can be split.
func (store *Store) KnownFemaleIdolNames(ctx context.Context, names []string) (map[string]bool, error) {
	result := make(map[string]bool, len(names))
	if len(names) == 0 {
		return result, nil
	}
	var found []string
	if err := store.conn.WithContext(ctx).
		Model(&models.JavIdol{}).
		Where("gender = ? AND name IN ?", "female", names).
		Pluck("name", &found).Error; err != nil {
		return nil, fmt.Errorf("load known female idols: %w", err)
	}
	for _, name := range found {
		result[name] = true
	}
	return result, nil
}

func (store *Store) AppendJavMaleActors(ctx context.Context, javID int64, names []string) (bool, error) {
	if javID <= 0 {
		return false, errors.New("jav id must be positive")
	}
	unique := normalizeNames(names)
	if len(unique) == 0 {
		return false, nil
	}

	var updated bool
	err := store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var javRec models.Jav
		if err := tx.Select("id").Where("id = ?", javID).First(&javRec).Error; err != nil {
			return fmt.Errorf("get jav for male actor append: %w", err)
		}
		for _, name := range unique {
			// A bare female placeholder can exist when a scraped cast list was
			// imported before this pass ran. The male site is authoritative for
			// these names, so the placeholder is flipped instead of duplicated.
			idol, reclaimed, err := reclaimScrapedFemaleAsMaleTx(tx, name)
			if err != nil {
				return fmt.Errorf("reclaim placeholder %q: %w", name, err)
			}
			if !reclaimed {
				idol, err = findOrCreateJavIdolByNameOrAliasWithGenderTx(tx, name, models.ActorGenderMale)
				if err != nil {
					return fmt.Errorf("ensure male actor %q: %w", name, err)
				}
			}
			res := tx.
				Where("jav_id = ? AND jav_idol_id = ?", javID, idol.ID).
				FirstOrCreate(&models.JavIdolMap{JavID: javID, JavIdolID: idol.ID})
			if res.Error != nil {
				return fmt.Errorf("link male actor %q: %w", name, res.Error)
			}
			if res.RowsAffected > 0 {
				updated = true
			}
		}
		return nil
	})
	if err != nil {
		return false, err
	}
	return updated, nil
}

// reclaimScrapedFemaleAsMaleTx flips a female row that only exists because a
// scraped cast list was imported before the male-actor pass. A female actor with
// any profile data, cover or manual name is left alone.
func reclaimScrapedFemaleAsMaleTx(tx *gorm.DB, name string) (models.JavIdol, bool, error) {
	var idol models.JavIdol
	err := tx.Where("name = ? AND gender = ?", name, models.ActorGenderFemale).First(&idol).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return idol, false, nil
	}
	if err != nil {
		return idol, false, err
	}
	bare := idol.CoverImage == "" &&
		idol.CoverJavID == nil &&
		idol.BirthDate == nil &&
		idol.RomanName == "" &&
		idol.ChineseName == "" &&
		idol.HeightCM == nil &&
		idol.Bust == nil &&
		idol.Waist == nil &&
		idol.Hips == nil &&
		idol.Cup == nil
	if !bare {
		return idol, false, nil
	}
	if err := tx.Model(&models.JavIdol{}).
		Where("id = ?", idol.ID).
		Update("gender", models.ActorGenderMale).Error; err != nil {
		return idol, false, err
	}
	idol.Gender = models.ActorGenderMale
	return idol, true, nil
}

// UpdateMissingJavSeriesStudios assigns a studio to series that can be inferred from a linked JAV row.
func (store *Store) UpdateMissingJavSeriesStudios(ctx context.Context) (int64, error) {
	type candidate struct {
		SeriesID int64 `gorm:"column:series_id"`
		StudioID int64 `gorm:"column:studio_id"`
	}

	var candidates []candidate
	if err := store.conn.WithContext(ctx).
		Table("jav_series js").
		Select("js.id AS series_id, MIN(j.studio_id) AS studio_id").
		Joins(`JOIN jav j ON (
			(COALESCE(js.is_english, 0) = 0 AND j.series_id = js.id)
			OR (COALESCE(js.is_english, 0) <> 0 AND j.series_en_id = js.id)
		)`).
		Where("js.studio_id IS NULL").
		Where("j.studio_id IS NOT NULL").
		Group("js.id").
		Scan(&candidates).Error; err != nil {
		return 0, fmt.Errorf("list jav series studio candidates: %w", err)
	}
	if len(candidates) == 0 {
		return 0, nil
	}

	var updated int64
	err := store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		for _, item := range candidates {
			if item.SeriesID <= 0 || item.StudioID <= 0 {
				continue
			}
			res := tx.Model(&models.JavSeries{}).
				Where("id = ? AND studio_id IS NULL", item.SeriesID).
				Update("studio_id", item.StudioID)
			if res.Error != nil {
				return fmt.Errorf("update jav series studio id=%d: %w", item.SeriesID, res.Error)
			}
			updated += res.RowsAffected
		}
		return nil
	})
	if err != nil {
		return 0, err
	}
	return updated, nil
}

// UpdateJavStudio records the studio lookup result for a JAV row.
func (store *Store) UpdateJavStudio(ctx context.Context, javID int64, studio string) error {
	if javID == 0 {
		return errors.New("jav id cannot be zero")
	}
	studio = strings.TrimSpace(studio)
	if studio == "" {
		return nil
	}
	return store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		rec, err := ensureStudioTx(tx, studio)
		if err != nil {
			return err
		}
		if err := tx.Model(&models.Jav{}).
			Where("id = ?", javID).
			Updates(map[string]any{
				"studio_id": rec.ID,
			}).Error; err != nil {
			return fmt.Errorf("update jav studio: %w", err)
		}
		return nil
	})
}

// UpdateJavStudioIfMissing records the studio lookup result without overwriting an existing studio.
func (store *Store) UpdateJavStudioIfMissing(ctx context.Context, javID int64, studio string) (bool, error) {
	if javID == 0 {
		return false, errors.New("jav id cannot be zero")
	}
	studio = strings.TrimSpace(studio)
	if studio == "" {
		return false, nil
	}
	var updated bool
	err := store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var javRec models.Jav
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
			Select("id", "studio_id").
			Where("id = ?", javID).
			First(&javRec).Error; err != nil {
			return fmt.Errorf("get jav studio: %w", err)
		}
		if javRec.StudioID != nil {
			return nil
		}
		rec, err := ensureStudioTx(tx, studio)
		if err != nil {
			return err
		}
		res := tx.Model(&models.Jav{}).
			Where("id = ? AND studio_id IS NULL", javID).
			Update("studio_id", rec.ID)
		if res.Error != nil {
			return fmt.Errorf("update missing jav studio: %w", res.Error)
		}
		updated = res.RowsAffected > 0
		return nil
	})
	if err != nil {
		return false, err
	}
	return updated, nil
}

// UpdateJavSeries records the series lookup result for a JAV row.
func (store *Store) UpdateJavSeries(ctx context.Context, javID int64, series string) error {
	if javID == 0 {
		return errors.New("jav id cannot be zero")
	}
	series = strings.TrimSpace(series)
	if series == "" {
		return nil
	}
	return store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var javRec models.Jav
		if err := tx.Select("id", "studio_id").Where("id = ?", javID).First(&javRec).Error; err != nil {
			return fmt.Errorf("get jav studio for series: %w", err)
		}
		rec, err := ensureSeriesWithStudioTx(tx, series, false, javRec.StudioID)
		if err != nil {
			return err
		}
		if err := tx.Model(&models.Jav{}).
			Where("id = ?", javID).
			Update("series_id", rec.ID).Error; err != nil {
			return fmt.Errorf("update jav series: %w", err)
		}
		return nil
	})
}

// UpdateJavSeriesIfMissing records the series lookup result without overwriting an existing series.
func (store *Store) UpdateJavSeriesIfMissing(ctx context.Context, javID int64, series string) (bool, error) {
	return store.updateJavSeriesIfMissing(ctx, javID, series, false)
}

// UpdateJavEnglishSeriesIfMissing stores an internal English series without
// overwriting an existing value. Background scanners no longer populate it.
func (store *Store) UpdateJavEnglishSeriesIfMissing(ctx context.Context, javID int64, series string) (bool, error) {
	return store.updateJavSeriesIfMissing(ctx, javID, series, true)
}

func (store *Store) updateJavSeriesIfMissing(ctx context.Context, javID int64, series string, isEnglish bool) (bool, error) {
	if javID == 0 {
		return false, errors.New("jav id cannot be zero")
	}
	series = strings.TrimSpace(series)
	if series == "" {
		return false, nil
	}
	var updated bool
	err := store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var javRec models.Jav
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
			Select("id", "studio_id", "series_id", "series_en_id").
			Where("id = ?", javID).
			First(&javRec).Error; err != nil {
			return fmt.Errorf("get jav studio for series: %w", err)
		}
		if isEnglish && javRec.SeriesEnID != nil {
			return nil
		}
		if !isEnglish && javRec.SeriesID != nil {
			return nil
		}
		rec, err := ensureSeriesWithStudioTx(tx, series, isEnglish, javRec.StudioID)
		if err != nil {
			return err
		}
		column := "series_id"
		if isEnglish {
			column = "series_en_id"
		}
		res := tx.Model(&models.Jav{}).
			Where("id = ? AND "+column+" IS NULL", javID).
			Update(column, rec.ID)
		if res.Error != nil {
			return fmt.Errorf("update missing jav series: %w", res.Error)
		}
		updated = res.RowsAffected > 0
		return nil
	})
	if err != nil {
		return false, err
	}
	return updated, nil
}

// AppendJavIdolsIfMissingForProvider appends idol mappings when none exist yet.
func (store *Store) AppendJavIdolsIfMissingForProvider(ctx context.Context, javID int64, names []string, provider metadata.Provider) (bool, error) {
	if javID == 0 {
		return false, errors.New("jav id cannot be zero")
	}
	return store.appendJavIdolsIfMissingForProvider(ctx, javID, names, provider)
}

func saveJavInfoTx(tx *gorm.DB, info *metadata.JavInfo, now ...time.Time) (*models.Jav, error) {
	if tx == nil {
		return nil, errors.New("tx is nil")
	}
	ts := time.Now()
	if len(now) > 0 {
		ts = now[0]
	}

	javRec, err := lockJavByCodeTx(tx, info.Code)
	if err != nil {
		return nil, err
	}
	if javRec == nil {
		javRec = &models.Jav{Code: info.Code, CoverCropPosition: 1}
	}
	provider := metadata.ParseProvider(int(info.Provider))
	if provider == metadata.ProviderJavDatabase || provider == metadata.ProviderThePornDB {
		return nil, errors.New("english JAV metadata cannot be persisted")
	}
	// Store the code the way the source labels it (259LUXU-1906, 390JAC-068)
	// so amateur/mgstage works do not fragment into two rows.
	info.Code = metadata.DisplayCode(info.Code)
	javRec.Code = info.Code
	// A source that returns no title (a bare search hit, a cached partial, a
	// blocked page) must not erase the title the record already has.
	if title := strings.TrimSpace(info.Title); title != "" && title != javRec.Title {
		javRec.Title = title
		javRec.ZhTitle = ""
	}
	// Keep an existing synopsis when a source has none.
	if desc := strings.TrimSpace(info.Description); desc != "" {
		javRec.Description = desc
	}
	// Chinese titles belong to manual editing and AI translation. Scraped
	// localized titles (including cached JavDB results) must not replace them.
	javRec.ReleaseUnix = info.ReleaseUnix
	javRec.DurationMin = info.DurationMin
	javRec.FetchedAt = ts
	if info.IsUncensored != nil {
		isUncensored := *info.IsUncensored
		javRec.IsUncensored = &isUncensored
	}
	manualMetadata := provider == metadata.ProviderManualScrape || provider == metadata.ProviderUser
	if studio := strings.TrimSpace(info.Studio); manualMetadata && studio != "" {
		studioRec, err := ensureStudioTx(tx, studio)
		if err != nil {
			return nil, err
		}
		javRec.StudioID = &studioRec.ID
	}
	if series := strings.TrimSpace(info.Series); manualMetadata && series != "" {
		seriesRec, err := ensureSeriesTx(tx, series)
		if err != nil {
			return nil, err
		}
		javRec.SeriesID = &seriesRec.ID
	}
	// Sample images are resolved lazily by the detail API. Metadata scans must
	// neither import provider sample images nor overwrite a previously resolved
	// list. Studio and series are enriched in the background; only explicit
	// manual input may write them during a scrape. Preserve the user-selected
	// portrait crop position as well.
	omit := []string{"sample_images", "watched_ms", "cover_crop_position"}
	if !manualMetadata {
		omit = append(omit, "studio_id", "series_id")
	}
	if err := tx.Omit(omit...).Save(javRec).Error; err != nil {
		return nil, fmt.Errorf("save jav: %w", err)
	}

	tags, err := ensureJavTagsTx(tx, info.Tags, info.Provider)
	if err != nil {
		return nil, err
	}
	// Manual metadata replaces the submitted collections, including empty lists.
	// Automatic providers retain their per-provider tags and fill missing idols.
	if provider == metadata.ProviderManualScrape {
		tagIDs := make([]int64, 0, len(tags))
		for _, tag := range tags {
			tagIDs = append(tagIDs, tag.ID)
		}
		if err := replaceJavScrapedTagsTx(tx, javRec.ID, tagIDs); err != nil {
			return nil, err
		}
		idols, err := ensureJavIdolsTx(tx, info.Actors)
		if err != nil {
			return nil, err
		}
		idolIDs := make([]int64, 0, len(idols))
		for _, idol := range idols {
			idolIDs = append(idolIDs, idol.ID)
		}
		if err := replaceJavIdolsTx(tx, javRec.ID, idolIDs); err != nil {
			return nil, err
		}
		return javRec, nil
	}
	if err := replaceJavTagsForProviderTx(tx, javRec.ID, tags, info.Provider); err != nil {
		return nil, err
	}
	if err := appendJavIdolsTx(tx, javRec, info.Actors); err != nil {
		return nil, err
	}
	return javRec, nil
}

// SetJavSampleImagesIfEmpty replaces empty results or a not-found sentinel with
// sample images, preserving any existing image list.
func (store *Store) SetJavSampleImagesIfEmpty(ctx context.Context, javID int64, images models.JavSampleImages) (models.JavSampleImages, error) {
	if javID <= 0 {
		return nil, errors.New("jav id must be positive")
	}
	images = normalizeJavSampleImages(images)
	if len(images) == 0 {
		return models.JavSampleImages{}, nil
	}

	result := store.conn.WithContext(ctx).
		Model(&models.Jav{}).
		Where("id = ?", javID).
		Where(`TRIM(COALESCE(sample_images, '')) IN ('', '[]', 'null') OR sample_images = ?`, models.NewJavSampleImagesNotFound()).
		UpdateColumn("sample_images", images)
	if result.Error != nil {
		return nil, fmt.Errorf("update JAV sample images: %w", result.Error)
	}

	var stored models.Jav
	if err := store.conn.WithContext(ctx).
		Select("id", "sample_images").
		Where("id = ?", javID).
		First(&stored).Error; err != nil {
		return nil, fmt.Errorf("load JAV sample images: %w", err)
	}
	if stored.SampleImages == nil {
		stored.SampleImages = models.JavSampleImages{}
	}
	return stored.SampleImages, nil
}

// MarkJavSampleImagesNotFound stores a sentinel without replacing an existing result.
func (store *Store) MarkJavSampleImagesNotFound(ctx context.Context, javID int64) error {
	if javID <= 0 {
		return errors.New("jav id must be positive")
	}
	if err := store.conn.WithContext(ctx).
		Model(&models.Jav{}).
		Where("id = ?", javID).
		Where(`TRIM(COALESCE(sample_images, '')) IN ('', '[]', 'null')`).
		UpdateColumn("sample_images", models.NewJavSampleImagesNotFound()).Error; err != nil {
		return fmt.Errorf("mark JAV sample images not found: %w", err)
	}
	return nil
}

func normalizeJavSampleImages(images models.JavSampleImages) models.JavSampleImages {
	normalized := make(models.JavSampleImages, 0, len(images))
	seen := make(map[string]struct{}, len(images))
	for _, image := range images {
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
		normalized = append(normalized, models.JavSampleImage{
			ThumbnailURL: thumbnailURL,
			DetailURL:    detailURL,
		})
	}
	return normalized
}

// UpdateJavIsUncensoredIfUnknown records an uncensored/censored classification
// without overwriting an existing explicit value.
func (store *Store) UpdateJavIsUncensoredIfUnknown(ctx context.Context, javID int64, isUncensored bool) error {
	if javID == 0 {
		return errors.New("jav id cannot be zero")
	}
	if err := store.conn.WithContext(ctx).
		Model(&models.Jav{}).
		Where("id = ? AND is_uncensored IS NULL", javID).
		Update("is_uncensored", isUncensored).Error; err != nil {
		return fmt.Errorf("update jav is_uncensored: %w", err)
	}
	return nil
}

func normalizeJavTagProvider(provider metadata.Provider) metadata.Provider {
	provider = metadata.ParseProvider(int(provider))
	if provider == metadata.ProviderUnknown {
		return metadata.ProviderJavBus
	}
	return provider
}

func lockJavByCodeTx(tx *gorm.DB, code string) (*models.Jav, error) {
	var javRec models.Jav
	err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("code = ?", code).First(&javRec).Error
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, nil
		}
		return nil, fmt.Errorf("get jav by code: %w", err)
	}
	return &javRec, nil
}

// ResolveJavStudioName maps a scraped studio name onto the name the library
// stores, using the same alias table the writer uses. Without it the page shows
// the raw "プレステージ" while the row holds "Prestige" and the field reads
// "changed" on every scrape.
func (store *Store) ResolveJavStudioName(ctx context.Context, name string) string {
	trimmed := strings.TrimSpace(name)
	if trimmed == "" {
		return ""
	}
	var studioName string
	if err := store.conn.WithContext(ctx).
		Table("jav_studio").
		Select("name").
		Where("name = ?", trimmed).
		Limit(1).
		Scan(&studioName).Error; err == nil && studioName != "" {
		return studioName
	}
	if err := store.conn.WithContext(ctx).
		Table("jav_studio_alias AS jsa").
		Select("js.name").
		Joins("JOIN jav_studio js ON js.id = jsa.jav_studio_id").
		Where("jsa.alias = ?", trimmed).
		Limit(1).
		Scan(&studioName).Error; err == nil && studioName != "" {
		return studioName
	}
	return util.CanonicalStudioName(trimmed)
}

func ensureStudioTx(tx *gorm.DB, name string) (*models.JavStudio, error) {
	name = util.CanonicalStudioName(strings.TrimSpace(name))
	if name == "" {
		return nil, errors.New("studio name cannot be empty")
	}
	studio, err := findJavStudioByNameOrAliasTx(tx, name)
	if err != nil {
		return nil, err
	}
	if studio != nil {
		return studio, nil
	}
	studio = &models.JavStudio{Name: name}
	if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(studio).Error; err != nil {
		return nil, fmt.Errorf("ensure studio %q: %w", name, err)
	}
	if studio.ID == 0 {
		if err := tx.Where("name = ?", name).First(studio).Error; err != nil {
			return nil, fmt.Errorf("load studio %q: %w", name, err)
		}
	}
	return studio, nil
}

func findJavStudioByNameOrAliasTx(tx *gorm.DB, name string) (*models.JavStudio, error) {
	var studio models.JavStudio
	err := tx.Where("name = ?", name).First(&studio).Error
	if err == nil {
		return &studio, nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, fmt.Errorf("load studio %q: %w", name, err)
	}
	err = tx.
		Table("jav_studio_alias jsa").
		Select("js.*").
		Joins("JOIN jav_studio js ON js.id = jsa.jav_studio_id").
		Where("jsa.alias = ?", name).
		Limit(1).
		Scan(&studio).Error
	if err != nil {
		return nil, fmt.Errorf("load studio alias %q: %w", name, err)
	}
	if studio.ID > 0 {
		return &studio, nil
	}
	return nil, nil
}

func ensureSeriesTx(tx *gorm.DB, name string) (*models.JavSeries, error) {
	return ensureSeriesWithStudioTx(tx, name, false, nil)
}

func ensureSeriesWithStudioTx(tx *gorm.DB, name string, isEnglish bool, studioID *int64) (*models.JavSeries, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return nil, errors.New("series name cannot be empty")
	}
	series := models.JavSeries{Name: name, IsEnglish: isEnglish}
	if studioID != nil && *studioID > 0 {
		series.StudioID = studioID
	}
	if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&series).Error; err != nil {
		return nil, fmt.Errorf("ensure series %q: %w", name, err)
	}
	if series.ID != 0 {
		return &series, nil
	}
	if err := tx.Where("name = ? AND is_english = ?", name, isEnglish).First(&series).Error; err != nil {
		return nil, fmt.Errorf("load series %q: %w", name, err)
	}
	return &series, nil
}

func ensureJavTagsTx(tx *gorm.DB, names []string, provider metadata.Provider) ([]models.JavTag, error) {
	unique, err := normalizeScrapedJavTagNames(names)
	if err != nil {
		return nil, err
	}
	if len(unique) == 0 {
		return nil, nil
	}
	var tags []models.JavTag
	seenTagIDs := map[int64]struct{}{}
	for _, name := range unique {
		// A registered alias (パンティストッキング → パンスト) wins over creating a
		// new tag, so variants fold onto the canonical tag the user picked.
		if aliased, ok, err := resolveJavTagAliasTx(tx, name); err != nil {
			return nil, err
		} else if ok {
			if _, dup := seenTagIDs[aliased.ID]; dup {
				continue
			}
			seenTagIDs[aliased.ID] = struct{}{}
			tags = append(tags, *aliased)
			continue
		}
		// A user-created tag with the same name wins: reuse it instead of
		// creating a second, scraped twin.

		var tag models.JavTag

		findErr := tx.Where("name = ?", name).Order("is_user DESC").First(&tag).Error

		switch {

		case errors.Is(findErr, gorm.ErrRecordNotFound):
			tag = models.JavTag{Name: name, IsUser: false}
			if err := tx.Create(&tag).Error; err != nil {
				return nil, fmt.Errorf("create jav tag %q: %w", name, err)
			}

		case findErr != nil:
			return nil, fmt.Errorf("find jav tag %q: %w", name, findErr)

		}

		tags = append(tags, tag)
	}
	return tags, nil
}

// CanonicalJavTagNames returns the names a scrape would actually store. The
// rescrape page shows the raw source list, which spells the same genre several
// ways (単体作品 / 單體作品 / 单体作品), so comparing it against the library showed
// "changed" forever.
func CanonicalJavTagNames(names []string) []string {
	canonical, err := normalizeScrapedJavTagNames(names)
	if err != nil {
		return names
	}
	return canonical
}

func normalizeScrapedJavTagNames(names []string) ([]string, error) {
	unique := make([]string, 0, len(names))
	seen := make(map[string]struct{}, len(names))
	for _, name := range names {
		name = strings.TrimSpace(name)
		if name == "" {
			continue
		}
		// Traditionalise first so simplified 无码 and traditional 無碼 collapse
		// onto the same canonical form before the 無修正 rewrite runs.
		traditional, err := util.TraditionalizeChineseName(name)
		if err != nil {
			return nil, fmt.Errorf("normalize scraped JAV tag %q: %w", name, err)
		}
		cleaned, keep := util.NormalizeJavTagName(traditional)
		if !keep {
			continue
		}
		if _, ok := seen[cleaned]; ok {
			continue
		}
		seen[cleaned] = struct{}{}
		unique = append(unique, cleaned)
	}
	return unique, nil
}

func replaceJavTagsForProviderTx(tx *gorm.DB, javID int64, tags []models.JavTag, provider metadata.Provider) error {
	if javID == 0 {
		return errors.New("jav id cannot be zero")
	}
	provider = normalizeJavTagProvider(provider)
	if err := tx.
		Where("jav_id = ? AND provider = ?", javID, int(provider)).
		Delete(&models.JavTagMap{}).Error; err != nil {
		return fmt.Errorf("delete jav tag maps for provider: %w", err)
	}
	if len(tags) == 0 {
		return nil
	}
	now := time.Now()
	rows := make([]models.JavTagMap, 0, len(tags))
	for _, tag := range tags {
		if tag.ID == 0 {
			continue
		}
		rows = append(rows, models.JavTagMap{JavID: javID, JavTagID: tag.ID, Provider: int(provider), CreatedAt: now})
	}
	if len(rows) == 0 {
		return nil
	}
	if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&rows).Error; err != nil {
		return fmt.Errorf("insert jav tag maps for provider: %w", err)
	}
	return nil
}

func deleteJavTagIfUnusedTx(tx *gorm.DB, tagID int64) error {
	if tagID <= 0 {
		return nil
	}
	var count int64
	if err := tx.Model(&models.JavTagMap{}).Where("jav_tag_id = ?", tagID).Count(&count).Error; err != nil {
		return fmt.Errorf("count jav tag maps: %w", err)
	}
	if count > 0 {
		return nil
	}
	if err := tx.Delete(&models.JavTag{}, tagID).Error; err != nil {
		return fmt.Errorf("delete jav tag: %w", err)
	}
	return nil
}

func appendJavIdolsTx(tx *gorm.DB, javRec *models.Jav, names []string) error {
	if javRec == nil || javRec.ID == 0 {
		return errors.New("jav record is missing")
	}

	var existingCount int64
	if err := tx.Model(&models.JavIdolMap{}).
		Where("jav_idol_map.jav_id = ?", javRec.ID).
		Count(&existingCount).Error; err != nil {
		return fmt.Errorf("count jav idol maps: %w", err)
	}
	if existingCount > 0 {
		return nil
	}

	idols, err := ensureJavIdolsTx(tx, names)
	if err != nil {
		return err
	}
	if len(idols) == 0 {
		return nil
	}
	if err := tx.Model(javRec).Association("Idols").Append(idols); err != nil {
		return fmt.Errorf("append jav idols: %w", err)
	}
	return nil
}

func (store *Store) appendJavIdolsIfMissingForProvider(ctx context.Context, javID int64, names []string, provider metadata.Provider) (bool, error) {
	provider = metadata.ParseProvider(int(provider))
	if provider == metadata.ProviderJavDatabase || provider == metadata.ProviderThePornDB {
		return false, errors.New("english JAV idols cannot be persisted")
	}
	unique := normalizeNames(names)
	if len(unique) == 0 {
		return false, nil
	}

	var updated bool
	err := store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var javRec models.Jav
		if err := tx.Select("id").Where("id = ?", javID).First(&javRec).Error; err != nil {
			return fmt.Errorf("get jav for idol append: %w", err)
		}
		var existingCount int64
		if err := tx.Model(&models.JavIdolMap{}).
			Where("jav_idol_map.jav_id = ?", javID).
			Count(&existingCount).Error; err != nil {
			return fmt.Errorf("count jav idol maps: %w", err)
		}
		if existingCount > 0 {
			return nil
		}

		idols, err := ensureJavIdolsTx(tx, unique)
		if err != nil {
			return err
		}
		if len(idols) == 0 {
			return nil
		}
		if err := tx.Model(&javRec).Association("Idols").Append(idols); err != nil {
			return fmt.Errorf("append jav idols: %w", err)
		}
		updated = true
		return nil
	})
	if err != nil {
		return false, err
	}
	return updated, nil
}

func ensureJavIdolsTx(tx *gorm.DB, names []string) ([]models.JavIdol, error) {
	unique := normalizeNames(names)
	if len(unique) == 0 {
		return nil, nil
	}
	var idols []models.JavIdol
	for _, name := range unique {
		idol, err := findOrCreateJavIdolByNameOrAliasTx(tx, name)
		if err != nil {
			return nil, fmt.Errorf("ensure jav idol %q: %w", name, err)
		}
		idols = append(idols, idol)
	}
	return idols, nil
}

// ensureJavMaleActorsTx resolves cast names the source marked as male, creating
// male rows instead of defaulting them to actresses.
func ensureJavMaleActorsTx(tx *gorm.DB, names []string) ([]models.JavIdol, error) {
	unique := normalizeNames(names)
	if len(unique) == 0 {
		return nil, nil
	}
	var idols []models.JavIdol
	for _, name := range unique {
		// A name scraped as an actress earlier may already own a bare female row;
		// reclaim it instead of failing on the unique name index.
		idol, reclaimed, err := reclaimScrapedFemaleAsMaleTx(tx, name)
		if err != nil {
			return nil, fmt.Errorf("ensure jav male actor %q: %w", name, err)
		}
		if !reclaimed {
			idol, err = findOrCreateJavIdolByNameOrAliasWithGenderTx(tx, name, models.ActorGenderMale)
			if err != nil {
				return nil, fmt.Errorf("ensure jav male actor %q: %w", name, err)
			}
		}
		idols = append(idols, idol)
	}
	return idols, nil
}

// findOrCreateJavIdolByNameOrAliasTx resolves a name coming from a scraped cast
// list. Those lists mix performers, so a name that already belongs to a male
// actor is that same person and must not be duplicated as a female actor. A
// name nobody owns yet still defaults to female, which is the common case.
func findOrCreateJavIdolByNameOrAliasTx(tx *gorm.DB, name string) (models.JavIdol, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return models.JavIdol{}, ErrJavActorNameEmpty
	}
	var male models.JavIdol
	if err := tx.Where("name = ? AND gender = ?", name, models.ActorGenderMale).First(&male).Error; err == nil {
		return male, nil
	} else if !errors.Is(err, gorm.ErrRecordNotFound) {
		return models.JavIdol{}, err
	}
	var aliasOwner models.JavIdol
	if err := tx.
		Table("jav_idol_alias jia").
		Select("ji.*").
		Joins("JOIN jav_idol ji ON ji.id = jia.jav_idol_id").
		Where("jia.alias = ? AND ji.gender = ?", name, models.ActorGenderMale).
		Limit(1).
		Scan(&aliasOwner).Error; err != nil {
		return models.JavIdol{}, err
	}
	if aliasOwner.ID > 0 {
		return aliasOwner, nil
	}
	return findOrCreateJavIdolByNameOrAliasWithGenderTx(tx, name, models.ActorGenderFemale)
}

// findOrCreateJavIdolByNameOrAliasWithGenderTx never resolves a name/alias to an
// actor of the other gender: reusing one would silently mix male and female
// associations. New rows always carry an explicit gender.
func findOrCreateJavIdolCoreTx(tx *gorm.DB, name, gender string) (models.JavIdol, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return models.JavIdol{}, ErrJavActorNameEmpty
	}

	if !models.IsValidActorGender(gender) {
		return models.JavIdol{}, fmt.Errorf("invalid actor gender %q", gender)
	}
	var idol models.JavIdol
	// A male and a female actor may share one display name, so the lookup is
	// scoped by gender: a name owned by the other gender is a different person
	// and must not block creating this one.
	err := tx.Where("name = ? AND gender = ?", name, gender).First(&idol).Error
	if err == nil {
		return idol, nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return models.JavIdol{}, err
	}
	err = tx.
		Table("jav_idol_alias jia").
		Select("ji.*").
		Joins("JOIN jav_idol ji ON ji.id = jia.jav_idol_id").
		Where("jia.alias = ? AND ji.gender = ?", name, gender).
		Limit(1).
		Scan(&idol).Error
	if err != nil {
		return models.JavIdol{}, err
	}
	if idol.ID > 0 {
		return idol, nil
	}
	// Scrapers answering in Chinese hand back the simplified form (纱々原ゆり)
	// while the library stores the Japanese one (紗々原ゆり). Matching on the
	// simplified form keeps that from becoming a second actor.
	if matched, ok, err := findJavIdolByVariantNameTx(tx, name, gender); err != nil {
		return models.JavIdol{}, err
	} else if ok {
		if LooksLikeJavIdolAlias(name) {
			// 这个写法如果正好是别的女优的名字，就不能记成别名——否则会出现
			// 两个一模一样的名字（一个真名、一个别人的别名），列表里看起来像重复条目。
			var nameOwner int64
			if countErr := tx.Model(&models.JavIdol{}).
				Where("id <> ? AND name = ? AND gender = ?", matched.ID, name, gender).
				Count(&nameOwner).Error; countErr != nil {
				return models.JavIdol{}, fmt.Errorf("check actor name owner %q: %w", name, countErr)
			}
			if nameOwner == 0 {
				err = tx.Where(models.JavIdolAlias{JavIdolID: matched.ID, Alias: name}).
					FirstOrCreate(&models.JavIdolAlias{}).Error
			}
		}
		if err != nil {
			return models.JavIdol{}, fmt.Errorf("record actor name variant %q: %w", name, err)
		}
		return matched, nil
	}
	idol = models.JavIdol{Name: name, Gender: gender}
	if err := tx.Create(&idol).Error; err != nil {
		return models.JavIdol{}, err
	}
	return idol, nil
}

// findJavIdolBySimplifiedNameTx resolves a name that differs from a stored one
// only by traditional/simplified Chinese characters. It is a fallback used after
// the exact name and alias lookups miss.
func findJavIdolByVariantNameTx(tx *gorm.DB, name, gender string) (models.JavIdol, bool, error) {
	var idols []models.JavIdol
	if err := tx.Where("gender = ?", gender).Find(&idols).Error; err != nil {
		return models.JavIdol{}, false, fmt.Errorf("list jav idols for name variant: %w", err)
	}
	for _, idol := range idols {
		if idol.Name == name {
			continue
		}
		if namesLookLikeSamePerson(idol.Name, name) {
			return idol, true, nil
		}
	}
	var aliasRows []struct {
		JavIDolID int64  `gorm:"column:jav_idol_id"`
		Alias     string `gorm:"column:alias"`
	}
	if err := tx.
		Table("jav_idol_alias jia").
		Select("jia.jav_idol_id AS jav_idol_id, jia.alias AS alias").
		Joins("JOIN jav_idol ji ON ji.id = jia.jav_idol_id").
		Where("ji.gender = ?", gender).
		Scan(&aliasRows).Error; err != nil {
		return models.JavIdol{}, false, fmt.Errorf("list jav idol aliases for name variant: %w", err)
	}
	for _, row := range aliasRows {
		if !namesLookLikeSamePerson(row.Alias, name) {
			continue
		}
		var idol models.JavIdol
		if err := tx.Where("id = ?", row.JavIDolID).First(&idol).Error; err != nil {
			return models.JavIdol{}, false, err
		}
		return idol, true, nil
	}
	return models.JavIdol{}, false, nil
}

// MergeJavIdols physically moves source idol relationships onto canonicalID and records source names as aliases.
func (store *Store) MergeJavIdols(ctx context.Context, canonicalID int64, sourceIDs []int64, directoryIDs []int64) (*JavIdolSummary, error) {
	if canonicalID <= 0 {
		return nil, errors.New("canonical_id must be positive")
	}
	cleanSourceIDs := make([]int64, 0, len(sourceIDs))
	seen := map[int64]bool{}
	for _, id := range uniqueInt64s(sourceIDs) {
		if id <= 0 || id == canonicalID || seen[id] {
			continue
		}
		seen[id] = true
		cleanSourceIDs = append(cleanSourceIDs, id)
	}
	if len(cleanSourceIDs) == 0 {
		return nil, errors.New("merge_ids required")
	}

	if err := store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var canonical models.JavIdol
		if err := tx.Where("id = ?", canonicalID).First(&canonical).Error; err != nil {
			return fmt.Errorf("find canonical jav idol: %w", err)
		}

		var sources []models.JavIdol
		if err := tx.Where("id IN ?", cleanSourceIDs).Find(&sources).Error; err != nil {
			return fmt.Errorf("find source jav idols: %w", err)
		}
		if len(sources) != len(cleanSourceIDs) {
			return gorm.ErrRecordNotFound
		}
		// Merging across genders would attach a male actor's works to an actress
		// (or the other way round) and break the strict gender split.
		for _, source := range sources {
			if source.Gender != canonical.Gender {
				return fmt.Errorf("cannot merge actor %d (%s) into actor %d (%s): genders differ", source.ID, source.Gender, canonical.ID, canonical.Gender)
			}
		}
		if err := moveJavIdolAliasesTx(tx, canonical, sources); err != nil {
			return err
		}
		if err := moveJavIdolMapsTx(tx, canonicalID, cleanSourceIDs); err != nil {
			return err
		}
		if err := moveJavIdolFavoriteMapsTx(tx, canonicalID, cleanSourceIDs); err != nil {
			return err
		}
		if err := inheritJavIdolCoverTx(tx, canonical, sources); err != nil {
			return err
		}
		if err := tx.Where("id IN ?", cleanSourceIDs).Delete(&models.JavIdol{}).Error; err != nil {
			return fmt.Errorf("delete merged jav idols: %w", err)
		}
		return nil
	}); err != nil {
		return nil, err
	}

	return store.GetJavIdolSummary(ctx, canonicalID, directoryIDs)
}

// MergeJavStudios moves source studio relationships onto canonicalID and records source names as aliases.
func (store *Store) MergeJavStudios(ctx context.Context, canonicalID int64, sourceIDs []int64, directoryIDs []int64) (*JavStudioSummary, error) {
	if canonicalID <= 0 {
		return nil, errors.New("canonical_id must be positive")
	}
	cleanSourceIDs := make([]int64, 0, len(sourceIDs))
	seen := map[int64]bool{}
	for _, id := range uniqueInt64s(sourceIDs) {
		if id <= 0 || id == canonicalID || seen[id] {
			continue
		}
		seen[id] = true
		cleanSourceIDs = append(cleanSourceIDs, id)
	}
	if len(cleanSourceIDs) == 0 {
		return nil, errors.New("merge_ids required")
	}

	if err := store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var canonical models.JavStudio
		if err := tx.Where("id = ?", canonicalID).First(&canonical).Error; err != nil {
			return fmt.Errorf("find canonical jav studio: %w", err)
		}
		var sources []models.JavStudio
		if err := tx.Where("id IN ?", cleanSourceIDs).Find(&sources).Error; err != nil {
			return fmt.Errorf("find source jav studios: %w", err)
		}
		if len(sources) != len(cleanSourceIDs) {
			return gorm.ErrRecordNotFound
		}
		return mergeJavStudiosTx(tx, canonical, sources)
	}); err != nil {
		return nil, err
	}
	return store.GetJavStudioSummary(ctx, canonicalID, directoryIDs)
}

func mergeJavStudiosTx(tx *gorm.DB, canonical models.JavStudio, sources []models.JavStudio) error {
	canonicalID := canonical.ID
	cleanSourceIDs := make([]int64, 0, len(sources))
	for _, source := range sources {
		cleanSourceIDs = append(cleanSourceIDs, source.ID)
	}
	if err := moveJavStudioAliasesTx(tx, canonical, sources); err != nil {
		return err
	}
	if err := tx.Model(&models.Jav{}).
		Where("studio_id IN ?", cleanSourceIDs).
		Update("studio_id", canonicalID).Error; err != nil {
		return fmt.Errorf("move jav studio works: %w", err)
	}
	if err := tx.Model(&models.JavSeries{}).
		Where("studio_id IN ?", cleanSourceIDs).
		Update("studio_id", canonicalID).Error; err != nil {
		return fmt.Errorf("move jav studio series: %w", err)
	}
	if err := moveJavStudioFavoriteMapsTx(tx, canonicalID, cleanSourceIDs); err != nil {
		return err
	}
	if err := tx.Where("id IN ?", cleanSourceIDs).Delete(&models.JavStudio{}).Error; err != nil {
		return fmt.Errorf("delete merged jav studios: %w", err)
	}
	return nil
}

func moveJavStudioAliasesTx(tx *gorm.DB, canonical models.JavStudio, sources []models.JavStudio) error {
	sourceIDs := make([]int64, 0, len(sources))
	for _, source := range sources {
		sourceIDs = append(sourceIDs, source.ID)
	}
	if len(sourceIDs) > 0 {
		if err := tx.Exec(
			`DELETE FROM jav_studio_alias
			WHERE jav_studio_id IN ?
			AND EXISTS (
				SELECT 1
				FROM jav_studio_alias canonical_alias
				WHERE canonical_alias.jav_studio_id = ?
				AND canonical_alias.alias = jav_studio_alias.alias
			)`,
			sourceIDs,
			canonical.ID,
		).Error; err != nil {
			return fmt.Errorf("delete duplicate jav studio aliases: %w", err)
		}
		if err := tx.Model(&models.JavStudioAlias{}).
			Where("jav_studio_id IN ?", sourceIDs).
			Update("jav_studio_id", canonical.ID).Error; err != nil {
			return fmt.Errorf("move jav studio aliases: %w", err)
		}
	}

	aliases := make([]models.JavStudioAlias, 0, len(sources))
	seen := map[string]bool{}
	for _, source := range sources {
		alias := strings.TrimSpace(source.Name)
		if alias == "" || alias == canonical.Name || seen[alias] {
			continue
		}
		seen[alias] = true
		aliases = append(aliases, models.JavStudioAlias{
			JavStudioID: canonical.ID,
			Alias:       alias,
			CreatedAt:   time.Now(),
		})
	}
	if len(aliases) == 0 {
		return nil
	}
	if err := tx.Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "alias"}},
		DoNothing: true,
	}).Create(&aliases).Error; err != nil {
		return fmt.Errorf("create jav studio aliases: %w", err)
	}
	return nil
}

func moveJavStudioFavoriteMapsTx(tx *gorm.DB, canonicalID int64, sourceIDs []int64) error {
	if err := tx.Exec(
		`INSERT OR IGNORE INTO jav_favorite_map (jav_favorite_group_id, entity_type, entity_id, created_at, sort_order)
		SELECT jav_favorite_group_id, entity_type, ?, MIN(created_at), MIN(sort_order)
		FROM jav_favorite_map
		WHERE entity_type = ? AND entity_id IN ?
		GROUP BY jav_favorite_group_id, entity_type`,
		canonicalID,
		JavFavoriteEntityStudio,
		sourceIDs,
	).Error; err != nil {
		return fmt.Errorf("move jav studio favorite maps: %w", err)
	}
	if err := tx.Where("entity_type = ? AND entity_id IN ?", JavFavoriteEntityStudio, sourceIDs).
		Delete(&models.JavFavoriteMap{}).Error; err != nil {
		return fmt.Errorf("delete source jav studio favorite maps: %w", err)
	}
	return nil
}

func moveJavIdolAliasesTx(tx *gorm.DB, canonical models.JavIdol, sources []models.JavIdol) error {
	sourceIDs := make([]int64, 0, len(sources))
	for _, source := range sources {
		sourceIDs = append(sourceIDs, source.ID)
	}
	if len(sourceIDs) > 0 {
		if err := tx.Exec(
			`DELETE FROM jav_idol_alias
			WHERE jav_idol_id IN ?
			AND EXISTS (
				SELECT 1
				FROM jav_idol_alias canonical_alias
				WHERE canonical_alias.jav_idol_id = ?
				AND canonical_alias.alias = jav_idol_alias.alias
			)`,
			sourceIDs,
			canonical.ID,
		).Error; err != nil {
			return fmt.Errorf("delete duplicate jav idol aliases: %w", err)
		}
		if err := tx.Model(&models.JavIdolAlias{}).
			Where("jav_idol_id IN ?", sourceIDs).
			Update("jav_idol_id", canonical.ID).Error; err != nil {
			return fmt.Errorf("move jav idol aliases: %w", err)
		}
	}

	aliases := make([]models.JavIdolAlias, 0, len(sources)*4)
	seen := map[string]bool{}
	addAlias := func(value string) {
		alias := strings.TrimSpace(value)
		if alias == "" || alias == canonical.Name || alias == canonical.RomanName || alias == canonical.ChineseName {
			return
		}
		key := strings.ToLower(alias)
		if seen[key] {
			return
		}
		seen[key] = true
		aliases = append(aliases, models.JavIdolAlias{
			JavIdolID: canonical.ID,
			Alias:     alias,
			CreatedAt: time.Now(),
		})
	}
	for _, source := range sources {
		addAlias(source.Name)
	}
	if len(aliases) == 0 {
		return nil
	}
	if err := tx.Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "alias"}},
		DoNothing: true,
	}).Create(&aliases).Error; err != nil {
		return fmt.Errorf("create jav idol aliases: %w", err)
	}
	return nil
}

func moveJavIdolMapsTx(tx *gorm.DB, canonicalID int64, sourceIDs []int64) error {
	if err := tx.Exec(
		`INSERT OR IGNORE INTO jav_idol_map (jav_id, jav_idol_id, created_at)
		SELECT jav_id, ?, MIN(created_at)
		FROM jav_idol_map
		WHERE jav_idol_id IN ?
		GROUP BY jav_id`,
		canonicalID,
		sourceIDs,
	).Error; err != nil {
		return fmt.Errorf("move jav idol maps: %w", err)
	}
	if err := tx.Where("jav_idol_id IN ?", sourceIDs).Delete(&models.JavIdolMap{}).Error; err != nil {
		return fmt.Errorf("delete source jav idol maps: %w", err)
	}
	return nil
}

func moveJavIdolFavoriteMapsTx(tx *gorm.DB, canonicalID int64, sourceIDs []int64) error {
	if err := tx.Exec(
		`INSERT OR IGNORE INTO jav_favorite_map (jav_favorite_group_id, entity_type, entity_id, created_at, sort_order)
		SELECT jav_favorite_group_id, entity_type, ?, MIN(created_at), MIN(sort_order)
		FROM jav_favorite_map
		WHERE entity_type = ? AND entity_id IN ?
		GROUP BY jav_favorite_group_id, entity_type`,
		canonicalID,
		JavFavoriteEntityIdol,
		sourceIDs,
	).Error; err != nil {
		return fmt.Errorf("move jav idol favorite maps: %w", err)
	}
	if err := tx.Where("entity_type = ? AND entity_id IN ?", JavFavoriteEntityIdol, sourceIDs).Delete(&models.JavFavoriteMap{}).Error; err != nil {
		return fmt.Errorf("delete source jav idol favorite maps: %w", err)
	}
	return nil
}

func inheritJavIdolCoverTx(tx *gorm.DB, canonical models.JavIdol, sources []models.JavIdol) error {
	if canonical.CoverJavID != nil {
		return nil
	}
	for _, source := range sources {
		if source.CoverJavID == nil {
			continue
		}
		if err := tx.Model(&models.JavIdol{}).
			Where("id = ?", canonical.ID).
			Updates(map[string]any{
				"cover_jav_id":    source.CoverJavID,
				"cover_crop_left": source.CoverCropLeft,
				"cover_crop_top":  source.CoverCropTop,
			}).Error; err != nil {
			return fmt.Errorf("inherit jav idol cover: %w", err)
		}
		return nil
	}
	return nil
}

// replaceJavIdolsTx replaces the actress (female) associations of a work. It is
// kept as a wrapper so the manual/auto scrape pipeline never touches male links.
func replaceJavIdolsTx(tx *gorm.DB, javID int64, idolIDs []int64) error {
	return replaceJavIdolsForGenderTx(tx, javID, idolIDs, models.ActorGenderFemale)
}

// replaceJavIdolsForGenderTx replaces only the associations whose actor has the
// requested gender. This is the root-cause fix for the previous full-table
// delete: editing actresses used to silently drop every male association (and
// vice versa). Supplying an id of the other gender, an unknown id or a duplicate
// is handled explicitly.
func replaceJavIdolsForGenderTx(tx *gorm.DB, javID int64, idolIDs []int64, gender string) error {
	if javID <= 0 {
		return errors.New("jav id cannot be zero")
	}
	if !models.IsValidActorGender(gender) {
		return fmt.Errorf("invalid actor gender %q", gender)
	}
	cleanIDs := uniqueInt64s(idolIDs)
	if len(cleanIDs) > 0 {
		var count int64
		if err := tx.Model(&models.JavIdol{}).
			Where("id IN ? AND gender = ?", cleanIDs, gender).
			Count(&count).Error; err != nil {
			return fmt.Errorf("find jav actors: %w", err)
		}
		if count != int64(len(cleanIDs)) {
			return fmt.Errorf("invalid %s actor id", gender)
		}
	}

	if err := tx.
		Exec(`DELETE FROM jav_idol_map WHERE jav_id = ? AND jav_idol_id IN (SELECT id FROM jav_idol WHERE gender = ?)`, javID, gender).
		Error; err != nil {
		return fmt.Errorf("delete %s jav actor maps: %w", gender, err)
	}

	if len(cleanIDs) == 0 {
		return nil
	}
	now := time.Now()
	rows := make([]models.JavIdolMap, 0, len(cleanIDs))
	for _, idolID := range cleanIDs {
		rows = append(rows, models.JavIdolMap{
			JavID:     javID,
			JavIdolID: idolID,
			CreatedAt: now,
		})
	}
	if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&rows).Error; err != nil {
		return fmt.Errorf("insert jav actor maps: %w", err)
	}
	return nil
}

func replaceJavScrapedTagsTx(tx *gorm.DB, javID int64, tagIDs []int64) error {
	if javID <= 0 {
		return errors.New("jav id cannot be zero")
	}
	cleanTagIDs := uniqueInt64s(tagIDs)
	// The editor sends every tag it shows, and that list mixes scraped tags
	// with hand-added ones. Split them instead of rejecting the save: scraped
	// ids get rewritten as scraping results, user ids stay mapped as user tags.
	var scrapedIDs []int64
	var userIDs []int64
	if len(cleanTagIDs) > 0 {
		var found []models.JavTag
		if err := tx.Model(&models.JavTag{}).
			Select("id", "is_user").
			Where("id IN ?", cleanTagIDs).
			Find(&found).Error; err != nil {
			return fmt.Errorf("find scraped jav tags: %w", err)
		}
		if len(found) != len(cleanTagIDs) {
			return errors.New("invalid scraped_tag_id")
		}
		for _, tag := range found {
			if tag.IsUser {
				userIDs = append(userIDs, tag.ID)
				continue
			}
			scrapedIDs = append(scrapedIDs, tag.ID)
		}
	}
	cleanTagIDs = scrapedIDs
	providers := visibleScrapedJavTagProviders()
	var oldTagIDs []int64
	if err := tx.Model(&models.JavTagMap{}).
		Where("jav_id = ? AND provider IN ?", javID, providers).
		Distinct().
		Pluck("jav_tag_id", &oldTagIDs).Error; err != nil {
		return fmt.Errorf("find scraped jav tag maps: %w", err)
	}
	if err := tx.
		Where("jav_id = ? AND provider IN ?", javID, providers).
		Delete(&models.JavTagMap{}).Error; err != nil {
		return fmt.Errorf("delete scraped jav tag maps: %w", err)
	}

	tags := make([]models.JavTag, 0, len(cleanTagIDs))
	for _, tagID := range cleanTagIDs {
		tags = append(tags, models.JavTag{ID: tagID})
	}
	if err := replaceJavTagsForProviderTx(tx, javID, tags, metadata.ProviderManualScrape); err != nil {
		return err
	}
	for _, tagID := range uniqueInt64s(oldTagIDs) {
		if err := deleteJavTagIfUnusedTx(tx, tagID); err != nil {
			return err
		}
	}
	if len(userIDs) > 0 {
		userTags := make([]models.JavTag, 0, len(userIDs))
		for _, tagID := range userIDs {
			userTags = append(userTags, models.JavTag{ID: tagID})
		}
		if err := replaceJavTagsForProviderTx(tx, javID, userTags, metadata.ProviderUser); err != nil {
			return err
		}
	}
	return nil
}

func setVideoLocationJavIDTx(tx *gorm.DB, locationID, expectedVideoID, javID int64, expectedUpdatedAt time.Time) error {
	if tx == nil {
		return errors.New("tx is nil")
	}
	q := tx.Model(&models.VideoLocation{}).Where("id = ?", locationID)
	if expectedVideoID > 0 {
		q = q.Where("video_id = ?", expectedVideoID).
			Where("jav_id IS NULL OR jav_id = ?", javID)
	} else if !expectedUpdatedAt.IsZero() {
		q = q.Where("updated_at = ?", expectedUpdatedAt)
	}
	res := q.Update("jav_id", javID)
	if res.Error != nil {
		return res.Error
	}
	if res.RowsAffected == 0 && (expectedVideoID > 0 || !expectedUpdatedAt.IsZero()) {
		ok, err := videoLocationHasJavIDTx(tx, locationID, expectedVideoID, javID)
		if err != nil {
			return err
		}
		if ok {
			return nil
		}
		return fmt.Errorf("video location %d stale or missing", locationID)
	}
	return nil
}

func videoLocationHasJavIDTx(tx *gorm.DB, locationID, expectedVideoID, javID int64) (bool, error) {
	if tx == nil {
		return false, errors.New("tx is nil")
	}
	var loc models.VideoLocation
	err := tx.Select("id", "video_id", "jav_id").Where("id = ?", locationID).First(&loc).Error
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return false, nil
		}
		return false, fmt.Errorf("get video location jav id: %w", err)
	}
	if expectedVideoID > 0 && loc.VideoID != expectedVideoID {
		return false, nil
	}
	return loc.JavID != nil && *loc.JavID == javID, nil
}

// SaveJavInfoOverwrite replaces every scraped field with this run's values.
//
// The normal upsert is conservative: it keeps an existing synopsis, ignores
// studio/series from automatic sources and only appends cast members. A manual
// rescrape is an explicit "take what the sources say now", so this variant
// writes the whole record and replaces the tag and cast lists.
func (store *Store) SaveJavInfoOverwrite(ctx context.Context, info *metadata.JavInfo) (*models.Jav, error) {
	if info == nil {
		return nil, errors.New("jav info is nil")
	}
	provider := metadata.ParseProvider(int(info.Provider))
	if provider == metadata.ProviderJavDatabase || provider == metadata.ProviderThePornDB {
		return nil, errors.New("english JAV metadata cannot be persisted")
	}
	// Store the code the way the source labels it (259LUXU-1906, 390JAC-068)
	// so amateur/mgstage works do not fragment into two rows.
	info.Code = metadata.DisplayCode(info.Code)

	var javRec *models.Jav
	err := store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		rec, err := lockJavByCodeTx(tx, info.Code)
		if err != nil {
			return err
		}
		if rec == nil {
			rec = &models.Jav{Code: info.Code, CoverCropPosition: 1}
		}
		rec.Code = info.Code
		if title := strings.TrimSpace(info.Title); title != "" {
			if rec.Title != title {
				rec.ZhTitle = ""
			}
			rec.Title = title
		}
		if desc := strings.TrimSpace(info.Description); desc != "" {
			rec.Description = desc
		}
		if info.ReleaseUnix > 0 {
			rec.ReleaseUnix = info.ReleaseUnix
		}
		if info.DurationMin > 0 {
			rec.DurationMin = info.DurationMin
		}
		if info.IsUncensored != nil {
			isUncensored := *info.IsUncensored
			rec.IsUncensored = &isUncensored
		}
		rec.FetchedAt = time.Now()
		if studio := strings.TrimSpace(info.Studio); studio != "" {
			studioRec, err := ensureStudioTx(tx, studio)
			if err != nil {
				return err
			}
			rec.StudioID = &studioRec.ID
		}
		if series := strings.TrimSpace(info.Series); series != "" {
			seriesRec, err := ensureSeriesTx(tx, series)
			if err != nil {
				return err
			}
			rec.SeriesID = &seriesRec.ID
		}
		// Sample images follow the scrape when the source returned them; the
		// portrait crop and watch progress stay manual.
		omit := []string{"watched_ms", "cover_crop_position"}
		if len(info.SampleImages) > 0 {
			samples := make(models.JavSampleImages, 0, len(info.SampleImages))
			for _, sample := range info.SampleImages {
				samples = append(samples, models.JavSampleImage{
					ThumbnailURL: sample.ThumbnailURL,
					DetailURL:    sample.DetailURL,
				})
			}
			rec.SampleImages = samples
		} else {
			omit = append(omit, "sample_images")
		}
		if err := tx.Omit(omit...).Save(rec).Error; err != nil {
			return fmt.Errorf("save jav: %w", err)
		}

		tags, err := ensureJavTagsTx(tx, info.Tags, info.Provider)
		if err != nil {
			return err
		}
		tagIDs := make([]int64, 0, len(tags))
		for _, tag := range tags {
			tagIDs = append(tagIDs, tag.ID)
		}
		if err := replaceJavScrapedTagsTx(tx, rec.ID, tagIDs); err != nil {
			return err
		}

		idols, err := ensureJavIdolsTx(tx, info.Actors)
		if err != nil {
			return err
		}
		maleIdols, err := ensureJavMaleActorsTx(tx, info.MaleActors)
		if err != nil {
			return err
		}
		femaleIDs := make([]int64, 0, len(idols))
		maleIDs := make([]int64, 0, len(idols)+len(maleIdols))
		for _, idol := range maleIdols {
			maleIDs = append(maleIDs, idol.ID)
		}
		for _, idol := range idols {
			if idol.Gender == models.ActorGenderMale {
				maleIDs = append(maleIDs, idol.ID)
				continue
			}
			femaleIDs = append(femaleIDs, idol.ID)
		}
		// Cast lists mix genders; each side owns its own associations.
		if err := replaceJavIdolsForGenderTx(tx, rec.ID, femaleIDs, models.ActorGenderFemale); err != nil {
			return err
		}
		if err := replaceJavIdolsForGenderTx(tx, rec.ID, maleIDs, models.ActorGenderMale); err != nil {
			return err
		}

		javRec = rec
		return nil
	})
	if err != nil {
		return nil, err
	}
	return javRec, nil
}

// attachJavIdolWorkCounts fills work_count on each cast member so the cards can
// order male actors by how often they appear.
func (store *Store) attachJavIdolWorkCounts(ctx context.Context, items []models.Jav) error {
	if len(items) == 0 {
		return nil
	}
	ids := make(map[int64]struct{}, 32)
	for _, item := range items {
		for _, idol := range item.Idols {
			if idol.ID > 0 {
				ids[idol.ID] = struct{}{}
			}
		}
	}
	if len(ids) == 0 {
		return nil
	}
	list := make([]int64, 0, len(ids))
	for id := range ids {
		list = append(list, id)
	}
	var rows []struct {
		JavIdolID int64 `gorm:"column:jav_idol_id"`
		Total     int64 `gorm:"column:total"`
	}
	if err := store.conn.WithContext(ctx).
		Table("jav_idol_map").
		Select("jav_idol_id, COUNT(DISTINCT jav_id) AS total").
		Where("jav_idol_id IN ?", list).
		Group("jav_idol_id").
		Scan(&rows).Error; err != nil {
		return fmt.Errorf("count jav idol works: %w", err)
	}
	counts := make(map[int64]int64, len(rows))
	for _, row := range rows {
		counts[row.JavIdolID] = row.Total
	}
	for i := range items {
		for j := range items[i].Idols {
			items[i].Idols[j].WorkCount = counts[items[i].Idols[j].ID]
		}
	}
	return nil
}

// UpdateJavCode rewrites the code of one record, used when a better parse exists.
func (store *Store) UpdateJavCode(ctx context.Context, id int64, code string) error {
	if id <= 0 || strings.TrimSpace(code) == "" {
		return errors.New("invalid jav code update")
	}
	return store.conn.WithContext(ctx).Model(&models.Jav{}).Where("id = ?", id).Update("code", strings.TrimSpace(code)).Error
}

// attachJavIdolAges fills AgeAtWork for every cast member: the age the actress
// had on the release date. It stays 0 when either date is unknown.
func attachJavIdolAges(items []models.Jav) {
	for index := range items {
		item := &items[index]
		if item.ReleaseUnix <= 0 || len(item.Idols) == 0 {
			continue
		}
		release := time.Unix(item.ReleaseUnix, 0).UTC()
		for idolIndex := range item.Idols {
			idol := &item.Idols[idolIndex]
			if idol.BirthDate == nil {
				continue
			}
			age := release.Year() - idol.BirthDate.Year()
			if release.Month() < idol.BirthDate.Month() ||
				(release.Month() == idol.BirthDate.Month() && release.Day() < idol.BirthDate.Day()) {
				age--
			}
			if age > 0 && age < 120 {
				idol.AgeAtWork = age
			}
		}
	}
}

// attachJavIdolFirstWork fills FirstWorkUnix with the release date of the
// oldest linked work, so the UI can show the age at that first work.
func (store *Store) attachJavIdolFirstWork(ctx context.Context, items []JavIdolSummary) error {
	if len(items) == 0 {
		return nil
	}
	ids := make([]int64, 0, len(items))
	for _, item := range items {
		ids = append(ids, item.ID)
	}
	type row struct {
		JavIdolID int64
		FirstUnix int64
		LastUnix  int64
	}
	// Works that are actually in the library win; records without a file are
	// often mis-attributed cast and would stretch the shot-age span.
	deadClause := ""
	if dead := store.deadDirectoryIDs(ctx); len(dead) > 0 {
		ids := make([]string, 0, len(dead))
		for _, id := range dead {
			ids = append(ids, strconv.FormatInt(id, 10))
		}
		deadClause = " AND vl.directory_id NOT IN (" + strings.Join(ids, ",") + ")"
	}
	load := func(inLibraryOnly bool) (map[int64][2]int64, error) {
		var rows []row
		q := store.conn.WithContext(ctx).
			Table("jav_idol_map m").
			Select("m.jav_idol_id AS jav_idol_id, MIN(j.release_unix) AS first_unix, MAX(j.release_unix) AS last_unix").
			Joins("JOIN jav j ON j.id = m.jav_id").
			Where("m.jav_idol_id IN ? AND j.release_unix > 0", ids)
		if inLibraryOnly {
			q = q.Where("EXISTS (SELECT 1 FROM video_location vl JOIN directory d2 ON d2.id = vl.directory_id WHERE vl.jav_id = j.id AND d2.enabled = 1" + deadClause + ")")
		}
		if err := q.Group("m.jav_idol_id").Scan(&rows).Error; err != nil {
			return nil, fmt.Errorf("attach idol first work: %w", err)
		}
		out := make(map[int64][2]int64, len(rows))
		for _, r := range rows {
			out[r.JavIdolID] = [2]int64{r.FirstUnix, r.LastUnix}
		}
		return out, nil
	}

	inLibrary, err := load(true)
	if err != nil {
		return err
	}
	pending := make([]int64, 0, len(ids))
	for _, id := range ids {
		if _, ok := inLibrary[id]; !ok {
			pending = append(pending, id)
		}
	}
	spans := inLibrary
	if len(pending) > 0 {
		all, err := load(false)
		if err != nil {
			return err
		}
		for _, id := range pending {
			if span, ok := all[id]; ok {
				spans[id] = span
			}
		}
	}
	for index := range items {
		span := spans[items[index].ID]
		items[index].FirstWorkUnix = span[0]
		items[index].LastWorkUnix = span[1]
	}
	return nil
}

// Age at the oldest / newest linked work, in years. Idols without a birthday
// or without a dated work sort last.

// workLibraryClause limits a work to the ones that are really playable: the
// file exists (its directory is still mounted) and the directory is enabled.
func workLibraryClause(deadDirs []int64) string {
	clause := "EXISTS (SELECT 1 FROM video_location vl JOIN directory d2 ON d2.id = vl.directory_id WHERE vl.jav_id = j2.id AND d2.enabled = 1"
	if len(deadDirs) > 0 {
		ids := make([]string, 0, len(deadDirs))
		for _, id := range deadDirs {
			ids = append(ids, strconv.FormatInt(id, 10))
		}
		clause += " AND vl.directory_id NOT IN (" + strings.Join(ids, ",") + ")"
	}
	return clause + ")"
}

// firstWorkUnixExpr / lastWorkUnixExpr prefer works that are in the library and
// fall back to every linked work for actresses whose files are all gone.
func firstWorkUnixExpr(lib string) string {
	return "COALESCE(" +
		"(SELECT MIN(j2.release_unix) FROM jav_idol_map m2 JOIN jav j2 ON j2.id = m2.jav_id WHERE m2.jav_idol_id = ji.id AND j2.release_unix > 0 AND " + lib + "), " +
		"(SELECT MIN(j2.release_unix) FROM jav_idol_map m2 JOIN jav j2 ON j2.id = m2.jav_id WHERE m2.jav_idol_id = ji.id AND j2.release_unix > 0))"
}

func lastWorkUnixExpr(lib string) string {
	return "COALESCE(" +
		"(SELECT MAX(j2.release_unix) FROM jav_idol_map m2 JOIN jav j2 ON j2.id = m2.jav_id WHERE m2.jav_idol_id = ji.id AND j2.release_unix > 0 AND " + lib + "), " +
		"(SELECT MAX(j2.release_unix) FROM jav_idol_map m2 JOIN jav j2 ON j2.id = m2.jav_id WHERE m2.jav_idol_id = ji.id AND j2.release_unix > 0))"
}

func firstWorkAgeOrder(lib string) string {
	expr := firstWorkUnixExpr(lib)
	return "ji.birth_date IS NULL, " + expr + " IS NULL, ((" + expr + ") - CAST(strftime('%s', ji.birth_date) AS INTEGER))"
}

func lastWorkAgeOrder(lib string) string {
	expr := lastWorkUnixExpr(lib)
	return "ji.birth_date IS NULL, " + expr + " IS NULL, ((" + expr + ") - CAST(strftime('%s', ji.birth_date) AS INTEGER))"
}

// Whole years between the birthday and the first / last linked work.
func firstWorkAgeExpr(lib string) string {
	return "CAST(((" + firstWorkUnixExpr(lib) + ") - CAST(strftime('%s', ji.birth_date) AS INTEGER)) / 31557600 AS INTEGER)"
}

func lastWorkAgeExpr(lib string) string {
	return "CAST(((" + lastWorkUnixExpr(lib) + ") - CAST(strftime('%s', ji.birth_date) AS INTEGER)) / 31557600 AS INTEGER)"
}

func (store *Store) workLibraryClause(ctx context.Context) string {
	return workLibraryClause(store.deadDirectoryIDs(ctx))
}

// defaultWorkLibraryClause is for the package-level query builders that have no
// store at hand; it resolves the shared connection.
func defaultWorkLibraryClause() string {
	store := Default()
	if store == nil {
		return workLibraryClause(nil)
	}
	return workLibraryClause(store.deadDirectoryIDs(context.Background()))
}

// deadDirectoryIDs reports configured directories whose path no longer exists
// on disk (typically an old or disconnected network mount). Cached for a few
// minutes; expired caches are refreshed in the background so a hanging os.Stat
// on a dead network mount never delays an HTTP request.
func (store *Store) deadDirectoryIDs(ctx context.Context) []int64 {
	deadDirMu.RLock()
	cached := deadDirCache
	fresh := cached != nil && time.Since(deadDirAt) < 5*time.Minute
	deadDirMu.RUnlock()
	if fresh {
		return cached
	}
	if deadDirRefreshMu.TryLock() {
		deadDirMu.RLock()
		stillFresh := deadDirCache != nil && time.Since(deadDirAt) < 5*time.Minute
		deadDirMu.RUnlock()
		if stillFresh {
			deadDirRefreshMu.Unlock()
			return deadDirCache
		}
		go func() {
			defer deadDirRefreshMu.Unlock()
			store.refreshDeadDirectories(context.WithoutCancel(ctx))
		}()
	}
	return cached
}

func (store *Store) refreshDeadDirectories(ctx context.Context) {
	type dirRow struct {
		ID   int64
		Path string
	}
	var rows []dirRow
	if err := store.conn.WithContext(ctx).Table("directory").Select("id, path").Scan(&rows).Error; err != nil {
		return
	}
	dead := make([]int64, 0, 4)
	for _, row := range rows {
		// Only a definite stat failure marks a directory dead. A slow mount that
		// times out is left alone so a busy LTX share cannot hide its whole library.
		if isDeadDirectoryPath(row.Path, 2*time.Second) {
			dead = append(dead, row.ID)
		}
	}
	deadDirMu.Lock()
	deadDirCache = dead
	deadDirAt = time.Now()
	deadDirMu.Unlock()
}

func isDeadDirectoryPath(path string, timeout time.Duration) bool {
	result := make(chan error, 1)
	go func() {
		_, err := os.Stat(path)
		result <- err
	}()
	select {
	case err := <-result:
		return err != nil
	case <-time.After(timeout):
		// Timed out on a slow/busy mount: treat as alive rather than hiding
		// a healthy library directory for five minutes.
		return false
	}
}

var (
	deadDirMu        sync.RWMutex
	deadDirRefreshMu sync.Mutex
	deadDirCache     []int64
	deadDirAt        time.Time
)
