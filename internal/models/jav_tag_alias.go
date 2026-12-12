package models

import "time"

// JavTagAlias maps one spelling of a tag onto the tag that should represent it.
// alias_norm is the normalized key (traditional→simplified, punctuation and case
// folded) and is unique, so 「パンスト」「パンティストッキング」「丝袜」 can all
// point at a single canonical tag.
type JavTagAlias struct {
	ID             int64     `json:"id" gorm:"primaryKey"`
	Alias          string    `json:"alias" gorm:"not null;default:''"`
	AliasNorm      string    `json:"alias_norm" gorm:"not null;default:'';uniqueIndex:idx_jav_tag_alias_norm"`
	CanonicalTagID int64     `json:"canonical_tag_id" gorm:"not null;default:0;index:idx_jav_tag_alias_canonical"`
	CreatedAt      time.Time `json:"created_at"`
	UpdatedAt      time.Time `json:"updated_at"`
}

// JavTagMergeLog records one tag merge so it can be undone later.
type JavTagMergeLog struct {
	ID          int64     `json:"id" gorm:"primaryKey"`
	TargetTagID int64     `json:"target_tag_id" gorm:"not null;default:0"`
	TargetName  string    `json:"target_name" gorm:"not null;default:''"`
	SourceNames string    `json:"source_names" gorm:"not null;default:''"`
	Payload     string    `json:"payload" gorm:"not null;default:''"`
	Undone      bool      `json:"undone" gorm:"type:integer;not null;default:0"`
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
}
