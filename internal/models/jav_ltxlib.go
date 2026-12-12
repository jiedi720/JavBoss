package models

import "time"

// JavLtxlibCode 记录某个番号在 ltxlib（Jasna-LTX 资源库）里是否已收录。
type JavLtxlibCode struct {
	Code      string    `json:"code" gorm:"primaryKey"`
	InLibrary bool      `json:"in_library" gorm:"type:integer;not null;default:0"`
	CheckedAt time.Time `json:"checked_at"`
	Source    string    `json:"source" gorm:"not null;default:''"`
}

func (JavLtxlibCode) TableName() string {
	return "jav_ltxlib_code"
}
