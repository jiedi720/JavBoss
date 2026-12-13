package db

import "gorm.io/gorm"

// applyJavIdolFavoriteGroup limits idol queries to members of one favorite
// group. It is split out of the upstream jav.go so dev's heavily customized
// jav.go does not need to be touched when porting the sidebar feature.
func applyJavIdolFavoriteGroup(q *gorm.DB, favoriteGroupID int64) *gorm.DB {
	if favoriteGroupID <= 0 {
		return q
	}
	return q.Joins("JOIN jav_favorite_map jifm_filter ON jifm_filter.entity_id = ji.id AND jifm_filter.entity_type = ? AND jifm_filter.jav_favorite_group_id = ?", JavFavoriteEntityIdol, favoriteGroupID)
}
