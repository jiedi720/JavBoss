package models

import (
	"database/sql/driver"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"javboss/internal/jav/scrape/metadata"

	"gorm.io/gorm"
)

// JavSampleImage stores the thumbnail and full-size URLs for a JAV sample image.
type JavSampleImage struct {
	ThumbnailURL string `json:"thumbnail_url"`
	DetailURL    string `json:"detail_url"`
}

const JavSampleImageNotFound = ":not_found"

// JavSampleImages persists a JAV sample image list as JSON.
type JavSampleImages []JavSampleImage

func NewJavSampleImagesNotFound() JavSampleImages {
	return JavSampleImages{{
		ThumbnailURL: JavSampleImageNotFound,
		DetailURL:    JavSampleImageNotFound,
	}}
}

func (images JavSampleImages) IsNotFound() bool {
	return len(images) == 1 &&
		images[0].ThumbnailURL == JavSampleImageNotFound &&
		images[0].DetailURL == JavSampleImageNotFound
}

func (images JavSampleImages) Value() (driver.Value, error) {
	if images == nil {
		images = JavSampleImages{}
	}
	data, err := json.Marshal(images)
	if err != nil {
		return nil, fmt.Errorf("marshal JAV sample images: %w", err)
	}
	return string(data), nil
}

func (images *JavSampleImages) Scan(value any) error {
	if images == nil {
		return fmt.Errorf("scan JAV sample images into nil receiver")
	}
	var data []byte
	switch typed := value.(type) {
	case nil:
		*images = JavSampleImages{}
		return nil
	case string:
		data = []byte(typed)
	case []byte:
		data = typed
	default:
		return fmt.Errorf("scan JAV sample images from %T", value)
	}
	if raw := strings.TrimSpace(string(data)); raw == "" || raw == "null" {
		*images = JavSampleImages{}
		return nil
	}
	if err := json.Unmarshal(data, images); err != nil {
		return fmt.Errorf("unmarshal JAV sample images: %w", err)
	}
	if *images == nil {
		*images = JavSampleImages{}
	}
	return nil
}

func (images JavSampleImages) MarshalJSON() ([]byte, error) {
	if images == nil {
		return []byte("[]"), nil
	}
	type sampleImagesAlias JavSampleImages
	return json.Marshal(sampleImagesAlias(images))
}

// Jav stores metadata fetched for a given code (may map to multiple videos).
type Jav struct {
	ID                           int64           `json:"id" gorm:"primaryKey"`
	Code                         string          `json:"code" gorm:"uniqueIndex"`
	Title                        string          `json:"title"`
	StudioID                     *int64          `json:"studio_id" gorm:"index"`
	Studio                       *JavStudio      `json:"studio,omitempty" gorm:"foreignKey:StudioID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:SET NULL"`
	SeriesID                     *int64          `json:"series_id" gorm:"index"`
	Series                       *JavSeries      `json:"series,omitempty" gorm:"foreignKey:SeriesID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:SET NULL"`
	SeriesEnID                   *int64          `json:"-" gorm:"index"`
	SeriesEn                     *JavSeries      `json:"-" gorm:"foreignKey:SeriesEnID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:SET NULL"`
	ReleaseUnix                  int64           `json:"release_unix"`
	DurationMin                  int             `json:"duration_min"`
	FetchedAt                    time.Time       `json:"fetched_at"`
	CreatedAt                    time.Time       `json:"created_at"`
	UpdatedAt                    time.Time       `json:"updated_at"`
	IsUncensored                 *bool           `json:"is_uncensored"`
	SampleImages                 JavSampleImages `json:"sample_images" gorm:"type:text;not null;default:'[]'"`
	FavoriteRating               float64         `json:"favorite_rating" gorm:"not null;default:0"`
	ZhTitle                      string          `json:"zh_title" gorm:"not null;default:''"`
	WatchedMS                    int64           `json:"watched_ms" gorm:"not null;default:0"`
	CoverCropPosition            float64         `json:"cover_crop_position" gorm:"not null;default:1"`
	NoSeries                     bool            `json:"no_series" gorm:"not null;default:false"`
	Description                  string          `json:"description" gorm:"not null;default:'"`
	ZhDescription                string          `json:"zh_description" gorm:"not null;default:''"`
	DescriptionTranslationModel  string          `json:"description_translation_model" gorm:"not null;default:''"`
	DescriptionTranslationSource string          `json:"-" gorm:"not null;default:''"`
	FullCode                     string          `json:"full_code" gorm:"-"`
	// Is4K is derived from the probed resolution of the title's videos, not from
	// the scraped 4K tag, so a mislabelled title cannot light up the cover badge.
	Is4K                     bool      `json:"is_4k" gorm:"-"`
	DescriptionTranslationAt int64     `json:"description_translation_at" gorm:"not null;default:0"`
	DescriptionTranslationMS int64     `json:"description_translation_ms" gorm:"not null;default:0"`
	Tags                     []JavTag  `json:"tags,omitempty" gorm:"-"`
	Idols                    []JavIdol `json:"idols,omitempty" gorm:"many2many:jav_idol_map"`
	Videos                   []Video   `json:"videos,omitempty" gorm:"-"`
	FavoriteCount            int64     `json:"favorite_count" gorm:"-"`
	// OrgasmCount 是用户累计记录的高潮次数；OrgasmAt 是最近一次 +1 的 unix
	// 秒，0 表示从未记录（次数被减回 0 时也清回 0）。
	OrgasmCount int   `json:"orgasm_count" gorm:"not null;default:0"`
	OrgasmAt    int64 `json:"orgasm_at" gorm:"not null;default:0"`
}

// JavFieldLock 记录「这部作品的这个刮削字段被用户锁定」，刮削不再覆盖。
type JavFieldLock struct {
	ID        int64     `json:"id" gorm:"primaryKey"`
	JavID     int64     `json:"jav_id" gorm:"not null;uniqueIndex:idx_jav_field_lock_jav_field"`
	Field     string    `json:"field" gorm:"not null;uniqueIndex:idx_jav_field_lock_jav_field"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

type JavStudio struct {
	ID        int64     `json:"id" gorm:"primaryKey"`
	Name      string    `json:"name" gorm:"uniqueIndex"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

type JavStudioAlias struct {
	ID          int64     `json:"id" gorm:"primaryKey"`
	JavStudioID int64     `json:"jav_studio_id" gorm:"not null;index"`
	JavStudio   JavStudio `json:"-" gorm:"foreignKey:JavStudioID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE"`
	Alias       string    `json:"alias" gorm:"not null;uniqueIndex"`
	CreatedAt   time.Time `json:"created_at"`
}

type JavSeries struct {
	ID        int64      `json:"id" gorm:"primaryKey"`
	Name      string     `json:"name" gorm:"uniqueIndex:idx_jav_series_name_language"`
	IsEnglish bool       `json:"-" gorm:"not null;default:0;uniqueIndex:idx_jav_series_name_language"`
	StudioID  *int64     `json:"studio_id" gorm:"index"`
	Studio    *JavStudio `json:"studio,omitempty" gorm:"foreignKey:StudioID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:SET NULL"`
	CreatedAt time.Time  `json:"created_at"`
	UpdatedAt time.Time  `json:"updated_at"`
	ZhName    string     `json:"zh_name" gorm:"not null;default:''"`
}

type JavTag struct {
	ID             int64           `json:"id" gorm:"primaryKey"`
	Name           string          `json:"name" gorm:"uniqueIndex:idx_jav_tag_name_user"`
	SimplifiedName string          `json:"simplified_name,omitempty" gorm:"-"`
	IsUser         bool            `json:"is_user" gorm:"not null;default:0;uniqueIndex:idx_jav_tag_name_user"`
	Provider       int             `json:"provider" gorm:"-"`
	CreatedAt      time.Time       `json:"created_at"`
	UpdatedAt      time.Time       `json:"updated_at"`
	CategoryID     *int64          `json:"category_id,omitempty" gorm:"index"`
	Category       *JavTagCategory `json:"category,omitempty" gorm:"foreignKey:CategoryID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:SET NULL"`
	// SortOrder keeps the manual order inside a category (0 = never dragged,
	// falls back to count/name sorting on the client).
	SortOrder int `json:"sort_order" gorm:"not null;default:0"`
	// Color is an optional per-tag colour (hex, e.g. #22c55e) used by custom tags.
	Color string `json:"color,omitempty" gorm:"not null;default:''"`
	// IsFavorite marks user-favorited tags (shown first in custom tag editing).
	IsFavorite bool `json:"is_favorite" gorm:"not null;default:0"`
}

type JavTagCategory struct {
	ID        int64     `json:"id" gorm:"primaryKey"`
	Name      string    `json:"name" gorm:"not null;uniqueIndex"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
	SortOrder int       `json:"sort_order" gorm:"not null;default:0"`
	// Locked 的整个分类不参与「自动整理分类」，里面的标签保持手动归属。
	// type:integer 与迁移建的列类型一致（bool 默认会映射成 numeric）。
	Locked bool `json:"locked" gorm:"type:integer;not null;default:0"`
}

// JavTagSnapshot 是标签库的一份快照（分类/标签/别名/映射），用于整理后回滚。
type JavTagSnapshot struct {
	ID        int64     `json:"id" gorm:"primaryKey"`
	Name      string    `json:"name" gorm:"not null;default:''"`
	Payload   string    `json:"payload" gorm:"not null;default:''"`
	TagCount  int       `json:"tag_count" gorm:"not null;default:0"`
	MapCount  int       `json:"map_count" gorm:"not null;default:0"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

type JavIdol struct {
	ID            int64      `json:"id" gorm:"primaryKey"`
	Gender        string     `json:"gender" gorm:"not null;default:female;index;uniqueIndex:idx_jav_idol_name_gender,priority:2"`
	Name          string     `json:"name" gorm:"uniqueIndex:idx_jav_idol_name_gender,priority:1"`
	RomanName     string     `json:"roman_name"`
	ChineseName   string     `json:"chinese_name"`
	HeightCM      *int       `json:"height_cm"`
	WeightKG      *int       `json:"weight_kg"`
	BirthDate     *time.Time `json:"birth_date"`
	Bust          *int       `json:"bust"`
	Waist         *int       `json:"waist"`
	Hips          *int       `json:"hips"`
	Cup           *int       `json:"cup"`
	CreatedAt     time.Time  `json:"created_at"`
	UpdatedAt     time.Time  `json:"updated_at"`
	CoverJavID    *int64     `json:"cover_jav_id" gorm:"index"`
	CoverCropLeft float64    `json:"cover_crop_left" gorm:"not null;default:0.53"`
	// WorkCount is derived per request (number of titles this actor appears in).
	WorkCount int64 `json:"work_count" gorm:"-"`
	// AgeAtWork is the age this actress had when the work was released, also
	// derived per request; 0 means the birthday or release date is unknown.
	AgeAtWork int `json:"age_at_work" gorm:"-"`
	// CoverImage stores the local cover file code (for example "idol-12") of a
	// cover uploaded or downloaded from a user supplied URL. An empty value
	// keeps the existing behaviour of deriving the cover from a work code.
	CoverImage string `json:"cover_image" gorm:"not null;default:''"`
	// CoverCropTop is the vertical anchor of the visible cover window as a
	// fraction of the image height (0 = top edge). Nil means "not chosen yet"
	// and the card falls back to its default anchor. It only has an effect when
	// the image is taller than the fixed card frame.
	CoverCropTop *float64 `json:"cover_crop_top" gorm:"column:cover_crop_top"`
	// DebutYear / RetireYear come from the actress profile's AV出演期間; nil
	// means the source did not state it. They are declared after CoverCropTop
	// because that is the order the goose migrations appended them to jav_idol;
	// schema_compare_test compares the jav_idol column order too.
	DebutYear       *int       `json:"debut_year,omitempty"`
	RetireYear      *int       `json:"retire_year,omitempty"`
	CareerCheckedAt *time.Time `json:"career_checked_at,omitempty"`
}

type JavIdolAlias struct {
	ID        int64     `json:"id" gorm:"primaryKey"`
	JavIdolID int64     `json:"jav_idol_id" gorm:"not null;index"`
	JavIdol   JavIdol   `json:"-" gorm:"foreignKey:JavIdolID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE"`
	Alias     string    `json:"alias" gorm:"not null;uniqueIndex"`
	CreatedAt time.Time `json:"created_at"`
}

type JavFavoriteGroup struct {
	ID         int64     `json:"id" gorm:"primaryKey"`
	EntityType string    `json:"entity_type" gorm:"not null;default:idol;uniqueIndex:idx_jav_favorite_group_type_name;index:idx_jav_favorite_group_type_sort,priority:1"`
	Name       string    `json:"name" gorm:"uniqueIndex:idx_jav_favorite_group_type_name"`
	CreatedAt  time.Time `json:"created_at"`
	UpdatedAt  time.Time `json:"updated_at"`
	SortOrder  int       `json:"sort_order" gorm:"not null;default:0;index:idx_jav_favorite_group_type_sort,priority:2"`
}

func (JavFavoriteGroup) TableName() string {
	return "jav_favorite_group"
}

type JavIdolFavoriteGroup = JavFavoriteGroup

type JavFavoriteMap struct {
	JavFavoriteGroupID int64            `gorm:"primaryKey;index:idx_jav_favorite_map_entity_type_entity_id_group_id,priority:3"`
	JavFavoriteGroup   JavFavoriteGroup `gorm:"foreignKey:JavFavoriteGroupID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE"`
	EntityType         string           `gorm:"not null;default:idol;index:idx_jav_favorite_map_entity_type_entity_id_group_id,priority:1"`
	EntityID           int64            `gorm:"primaryKey;index:idx_jav_favorite_map_entity_type_entity_id_group_id,priority:2"`
	CreatedAt          time.Time        `gorm:"autoCreateTime"`
	SortOrder          int              `gorm:"not null;default:0;index"`
}

// Many-to-many join tables.
type JavTagMap struct {
	JavID     int64     `gorm:"primaryKey"`
	Jav       Jav       `gorm:"foreignKey:JavID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE"`
	JavTagID  int64     `gorm:"primaryKey;index:idx_jav_tag_map_tag_provider,priority:1"`
	JavTag    JavTag    `gorm:"foreignKey:JavTagID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE"`
	Provider  int       `gorm:"primaryKey;not null;default:0;index;index:idx_jav_tag_map_tag_provider,priority:2"`
	CreatedAt time.Time `gorm:"autoCreateTime"`
}

type JavIdolMap struct {
	JavID     int64     `gorm:"primaryKey;index:idx_jav_idol_map_jav_idol_id_jav_id,priority:2"`
	Jav       Jav       `gorm:"foreignKey:JavID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE"`
	JavIdolID int64     `gorm:"primaryKey;index:idx_jav_idol_map_jav_idol_id_jav_id,priority:1"`
	JavIdol   JavIdol   `gorm:"foreignKey:JavIdolID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE"`
	CreatedAt time.Time `gorm:"autoCreateTime"`
}

// JavScrapeSnapshot keeps one manual rescrape result so the page can show
// earlier runs. The payload column holds the JSON the UI rendered.
type JavScrapeSnapshot struct {
	ID        int64     `json:"id" gorm:"primaryKey"`
	JavID     int64     `json:"jav_id" gorm:"index"`
	Code      string    `json:"code"`
	Payload   string    `json:"payload" gorm:"not null"`
	CreatedAt time.Time `json:"created_at"`
}

// JavWatchLog aggregates how long one title was watched on a given day. The
// playback session endpoint feeds it, so the statistics page can draw a trend
// and a calendar.
type JavWatchLog struct {
	ID    int64 `json:"id" gorm:"primaryKey"`
	JavID int64 `json:"jav_id" gorm:"not null;uniqueIndex:idx_jav_watch_log_jav_day,priority:2"`
	// WatchedOn is midnight of the local day the time belongs to.
	WatchedOn time.Time `json:"watched_on" gorm:"type:date;not null;uniqueIndex:idx_jav_watch_log_jav_day,priority:1"`
	Seconds   int64     `json:"seconds" gorm:"not null;default:0"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

// AfterFind fills the display code (259LUXU-1906 instead of LUXU-1906) so the
// cover shows the code the source uses.
func (jav *Jav) AfterFind(tx *gorm.DB) error {
	jav.FullCode = metadata.DisplayCode(jav.Code)
	return nil
}
