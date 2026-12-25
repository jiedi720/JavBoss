package db

import (
	"context"
	"fmt"
	"strings"
)

// JavRemovedIdol is an actress whose name matches a global search but who has
// no reachable file in the active library (typically removed by the one-star
// cleanup and/or on the actress blacklist). Global search shows these in their
// own section instead of adding rows to the active Idols section.
type JavRemovedIdol struct {
	ID           int64  `json:"id"`
	Name         string `json:"name"`
	RomanName    string `json:"roman_name"`
	ChineseName  string `json:"chinese_name"`
	Gender       string `json:"gender"`
	RemovedCount int64  `json:"removed_count"`
}

func (store *Store) ListRemovedJavIdols(ctx context.Context, search string, limit int) ([]JavRemovedIdol, error) {
	term := strings.TrimSpace(search)
	rows := []JavRemovedIdol{}
	if term == "" {
		return rows, nil
	}
	if limit <= 0 || limit > 50 {
		limit = 8
	}
	activeLibraryForIdolSQL := `EXISTS (
		SELECT 1 FROM jav_idol_map jim
		JOIN video_location vl ON vl.jav_id = jim.jav_id
		JOIN directory d ON d.id = vl.directory_id
		WHERE jim.jav_idol_id = ji.id
		  AND COALESCE(d.is_delete, 0) = 0
		  AND COALESCE(d.enabled, 1) <> 0
		  AND COALESCE(d.missing, 0) = 0)`
	query := store.conn.WithContext(ctx).
		Table("jav_idol ji").
		Select(`ji.id, ji.name, ji.roman_name, ji.chinese_name, ji.gender,
			(SELECT COUNT(DISTINCT jim2.jav_id) FROM jav_idol_map jim2
			 JOIN jav j2 ON j2.id = jim2.jav_id
			 WHERE jim2.jav_idol_id = ji.id AND NOT EXISTS (
				SELECT 1 FROM video_location vl2 JOIN directory d2 ON d2.id = vl2.directory_id
				WHERE vl2.jav_id = j2.id AND COALESCE(d2.is_delete, 0) = 0
				  AND COALESCE(d2.enabled, 1) <> 0 AND COALESCE(d2.missing, 0) = 0)) AS removed_count`).
		Where("NOT " + activeLibraryForIdolSQL)
	query = applyJavIdolSearch(query, term)
	if err := query.Order("removed_count DESC, ji.id ASC").Limit(limit).Scan(&rows).Error; err != nil {
		return nil, fmt.Errorf("list removed jav idols: %w", err)
	}
	return rows, nil
}
