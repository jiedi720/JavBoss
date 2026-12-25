package db

import (
	"context"
	"fmt"
	"strings"
)

// JavDeletedRecord is one title whose media is no longer reachable: the row and
// its metadata survive (typically after the one-star cleanup deleted the files,
// or after a library directory was removed/disabled), but no active
// video_location points at it, so the JAV list never shows it. Global search
// offers these separately so a 番号 can still be found.
type JavDeletedRecord struct {
	ID             int64   `json:"id"`
	Code           string  `json:"code"`
	Title          string  `json:"title"`
	ZhTitle        string  `json:"zh_title"`
	FavoriteRating float64 `json:"favorite_rating"`
	ReleaseUnix    int64   `json:"release_unix"`
	DurationMin    int64   `json:"duration_min"`
	Studio         string  `json:"studio"`
	Actresses      string  `json:"actresses"`
	Reason         string  `json:"reason"`
}

// activeJavLocationExistsSQL mirrors the predicate the JAV list uses to decide a
// title is "in the library"; keep the two in sync.
const activeJavLocationExistsSQL = `EXISTS (
	SELECT 1 FROM video_location vl
	JOIN directory d ON d.id = vl.directory_id
	WHERE vl.jav_id = jav.id
	  AND COALESCE(d.is_delete, 0) = 0
	  AND COALESCE(d.enabled, 1) <> 0
	  AND COALESCE(d.missing, 0) = 0)`

// CountOneStarInLibrary counts titles rated exactly one star that still have an
// active video location. It reuses activeJavLocationExistsSQL on purpose so the
// preview cannot drift from the "in library" definition used by the JAV list
// and the deleted-records query. favorite_rating is a REAL column: equality
// against 1.0 excludes 0.5 and 1.5, which an integer cast or a loose range
// would wrongly include (the host cleanup also matches favorite_rating=1).
func (store *Store) CountOneStarInLibrary(ctx context.Context) (int64, error) {
	var count int64
	if err := store.conn.WithContext(ctx).Table("jav").
		Where("jav.favorite_rating = ?", float64(1)).
		Where(activeJavLocationExistsSQL).
		Count(&count).Error; err != nil {
		return 0, fmt.Errorf("count one-star jav in library: %w", err)
	}
	return count, nil
}

// OneStarInLibraryEntry is one title the cleanup button would target. The UI
// shows these codes instead of a bare number so a wrong rating is caught
// before the irreversible cleanup runs.
type OneStarInLibraryEntry struct {
	JavID   int64  `json:"jav_id"`
	Code    string `json:"code"`
	Title   string `json:"title"`
	ZhTitle string `json:"zh_title"`
}

// ListOneStarInLibrary returns the same set as CountOneStarInLibrary, capped
// so a huge library cannot blow up the modal. The count remains authoritative
// even when this list is truncated.
func (store *Store) ListOneStarInLibrary(ctx context.Context, limit int) ([]OneStarInLibraryEntry, error) {
	if limit <= 0 || limit > 500 {
		limit = 200
	}
	var rows []OneStarInLibraryEntry
	err := store.conn.WithContext(ctx).Table("jav").
		Select("jav.id AS jav_id, jav.code, COALESCE(jav.title, '') AS title, COALESCE(jav.zh_title, '') AS zh_title").
		Where("jav.favorite_rating = ?", float64(1)).
		Where(activeJavLocationExistsSQL).
		Order("jav.code ASC").Limit(limit).Scan(&rows).Error
	if err != nil {
		return nil, fmt.Errorf("list one-star jav in library: %w", err)
	}
	if rows == nil {
		rows = []OneStarInLibraryEntry{}
	}
	return rows, nil
}

// ListJavDeletedRecords searches metadata of titles without any reachable file.
func (store *Store) ListJavDeletedRecords(ctx context.Context, search string, limit int) ([]JavDeletedRecord, error) {
	if limit <= 0 || limit > 100 {
		limit = 20
	}
	term := strings.TrimSpace(search)
	query := store.conn.WithContext(ctx).Table("jav").
		Select(`jav.id, jav.code, jav.title, jav.zh_title, jav.favorite_rating,
			COALESCE(jav.release_unix, 0) AS release_unix, COALESCE(jav.duration_min, 0) AS duration_min,
			COALESCE(js.name, '') AS studio,
			COALESCE((SELECT GROUP_CONCAT(ji.name, '、') FROM (
				SELECT jim.jav_id, jim.jav_idol_id FROM jav_idol_map jim
				WHERE jim.jav_id = jav.id GROUP BY jim.jav_idol_id LIMIT 4) jjj
				JOIN jav_idol ji ON ji.id = jjj.jav_idol_id), '') AS actresses`).
		Joins("LEFT JOIN jav_studio js ON js.id = jav.studio_id").
		Where("NOT " + activeJavLocationExistsSQL)
	if term != "" {
		like := "%" + term + "%"
		query = query.Where(
			"(jav.code LIKE ? OR jav.title LIKE ? OR jav.zh_title LIKE ? OR EXISTS ("+
				"SELECT 1 FROM jav_idol_map jim JOIN jav_idol ji ON ji.id = jim.jav_idol_id "+
				"WHERE jim.jav_id = jav.id AND ("+javIdolNameSearchSQL+")))",
			like, like, like, like, like, like, like,
		)
	}
	var rows []JavDeletedRecord
	if err := query.Order("jav.favorite_rating DESC, jav.code ASC").Limit(limit).
		Scan(&rows).Error; err != nil {
		return nil, fmt.Errorf("list deleted jav records: %w", err)
	}
	// The row survives, so "no file" is the only shared cause worth naming; the
	// list is ordered by rating because one-star cleanups dominate it.
	for i := range rows {
		rows[i].Reason = "missing_files"
	}
	return rows, nil
}
