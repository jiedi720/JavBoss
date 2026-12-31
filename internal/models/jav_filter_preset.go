package models

import "time"

// JavFilterPreset 常用筛选（由上游 v2.3.0 引入，dev 额外保存了一批自有的筛选条件）。
type JavFilterPreset struct {
	ID        int64            `json:"id" gorm:"primaryKey"`
	Name      string           `json:"name" gorm:"not null"`
	Filters   JavPresetFilters `json:"filters" gorm:"type:text;not null;serializer:json"`
	CreatedAt time.Time        `json:"created_at"`
	UpdatedAt time.Time        `json:"updated_at"`
}

func (JavFilterPreset) TableName() string {
	return "jav_filter_preset"
}

// JavPresetFilters 描述「常用筛选」保存的条件。
// 前半部分是上游 v2.3.0 的字段；后半部分是 dev 的筛选器额外支持的字段
//（通过状态、喜爱度区间、收藏相关开关、拍摄年龄、高潮次数、单体作品）。
type JavPresetFilters struct {
	Search          string    `json:"search"`
	IdolIDs         []int64   `json:"idol_ids"`
	TagIDs          []int64   `json:"tag_ids"`
	StudioID        *int64    `json:"studio_id"`
	SeriesID        *int64    `json:"series_id"`
	Prefix          string    `json:"prefix"`
	ActorCounts     []int64   `json:"actor_counts"`
	MovieType       string    `json:"movie_type"`
	FavoriteGroupID *int64    `json:"favorite_group_id"`
	FavoriteRatings []float64 `json:"favorite_ratings"`

	SoloOnly               bool    `json:"solo_only,omitempty"`
	Watched                string  `json:"watched,omitempty"`
	FavoriteRatingEnabled  bool    `json:"favorite_rating_enabled,omitempty"`
	FavoriteRatingMin      float64 `json:"favorite_rating_min,omitempty"`
	FavoriteRatingMax      float64 `json:"favorite_rating_max,omitempty"`
	FavoriteOnly           bool    `json:"favorite_only,omitempty"`
	FavoriteExclude        bool    `json:"favorite_exclude,omitempty"`
	FavoriteActress        bool    `json:"favorite_actress,omitempty"`
	FavoriteActressExclude bool    `json:"favorite_actress_exclude,omitempty"`
	WorkAgeEnabled         bool    `json:"work_age_enabled,omitempty"`
	WorkAgeMin             int     `json:"work_age_min,omitempty"`
	WorkAgeMax             int     `json:"work_age_max,omitempty"`
	OrgasmMin              int     `json:"orgasm_min,omitempty"`
}
