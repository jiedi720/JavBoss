package migrations

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"javboss/internal/models"

	"github.com/pressly/goose/v3"
)

// dev 早先自己实现过「筛选预设」，保存在 config.jav_filter_presets 里（query 结构）。
// 上游 v2.3.0 的「常用筛选」改存 jav_filter_preset 表（filters 结构）。
// 这里把 dev 已有预设按字段对应关系搬进新表，并保留 dev 独有的筛选条件。
func init() {
	goose.AddNamedMigrationContext("202612310001_migrate_dev_jav_filter_presets.go", migrateDevJavFilterPresets, irreversibleMigration)
}

type legacyDevPresetQuery struct {
	Search                 string   `json:"search"`
	Prefix                 string   `json:"prefix"`
	IdolIDs                []int64  `json:"idolIds"`
	TagIDs                 []int64  `json:"tagIds"`
	Studio                 *struct {
		ID   int64  `json:"id"`
		Name string `json:"name"`
	} `json:"studio"`
	Series *struct {
		ID   int64  `json:"id"`
		Name string `json:"name"`
	} `json:"series"`
	SoloOnly               bool              `json:"soloOnly"`
	Watched                string            `json:"watched"`
	FavoriteRatingEnabled  bool              `json:"favoriteRatingEnabled"`
	FavoriteRatingMin      float64           `json:"favoriteRatingMin"`
	FavoriteRatingMax      float64           `json:"favoriteRatingMax"`
	FavoriteOnly           bool              `json:"favoriteOnly"`
	FavoriteExclude        bool              `json:"favoriteExclude"`
	FavoriteActress        bool              `json:"favoriteActress"`
	FavoriteActressExclude bool              `json:"favoriteActressExclude"`
	FavoriteGroupID        *int64            `json:"favoriteGroupId"`
	ActorCounts            []int64           `json:"actorCounts"`
	MovieType              string            `json:"movieType"`
	WorkAgeEnabled         bool              `json:"workAgeEnabled"`
	WorkAgeMin             int               `json:"workAgeMin"`
	WorkAgeMax             int               `json:"workAgeMax"`
	OrgasmMin              int               `json:"orgasmMin"`
}

type legacyDevPreset struct {
	ID    string                `json:"id"`
	Name  string                `json:"name"`
	Query legacyDevPresetQuery  `json:"query"`
}

func migrateDevJavFilterPresets(ctx context.Context, tx *sql.Tx) error {
	var raw string
	err := tx.QueryRowContext(ctx, `SELECT value FROM config WHERE key = 'jav_filter_presets'`).Scan(&raw)
	if err == sql.ErrNoRows || strings.TrimSpace(raw) == "" {
		return nil
	}
	if err != nil {
		return err
	}
	var legacy []legacyDevPreset
	if err := json.Unmarshal([]byte(raw), &legacy); err != nil {
		// 旧数据坏了不能让升级失败，留着 config 里的原始备份就好。
		return nil
	}
	now := time.Now()
	for _, item := range legacy {
		name := strings.TrimSpace(item.Name)
		if name == "" {
			continue
		}
		var existing int
		if err := tx.QueryRowContext(ctx, `SELECT COUNT(1) FROM jav_filter_preset WHERE name = ?`, name).Scan(&existing); err != nil {
			return err
		}
		if existing > 0 {
			continue
		}
		q := item.Query
		filters := models.JavPresetFilters{
			Search:                 strings.TrimSpace(q.Search),
			IdolIDs:                q.IdolIDs,
			TagIDs:                 q.TagIDs,
			Prefix:                 strings.TrimSpace(q.Prefix),
			ActorCounts:            q.ActorCounts,
			MovieType:              strings.TrimSpace(q.MovieType),
			FavoriteRatings:        []float64{},
			SoloOnly:               q.SoloOnly,
			Watched:                q.Watched,
			FavoriteRatingEnabled:  q.FavoriteRatingEnabled,
			FavoriteRatingMin:      q.FavoriteRatingMin,
			FavoriteRatingMax:      q.FavoriteRatingMax,
			FavoriteOnly:           q.FavoriteOnly,
			FavoriteExclude:        q.FavoriteExclude,
			FavoriteActress:        q.FavoriteActress,
			FavoriteActressExclude: q.FavoriteActressExclude,
			FavoriteGroupID:        q.FavoriteGroupID,
			WorkAgeEnabled:         q.WorkAgeEnabled,
			WorkAgeMin:             q.WorkAgeMin,
			WorkAgeMax:             q.WorkAgeMax,
			OrgasmMin:              q.OrgasmMin,
		}
		if q.Studio != nil {
			id := q.Studio.ID
			filters.StudioID = &id
		}
		if q.Series != nil {
			id := q.Series.ID
			filters.SeriesID = &id
		}
		blob, err := json.Marshal(filters)
		if err != nil {
			return fmt.Errorf("encode legacy preset %s: %w", name, err)
		}
		if _, err := tx.ExecContext(ctx,
			`INSERT INTO jav_filter_preset (name, filters, created_at, updated_at) VALUES (?, ?, ?, ?)`,
			name, string(blob), now, now); err != nil {
			return fmt.Errorf("insert legacy preset %s: %w", name, err)
		}
	}
	return nil
}
