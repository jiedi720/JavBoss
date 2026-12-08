package db

import (
	"context"

	"javboss/internal/models"
)

// JavHistoryEntry is one row of the watch history: the title plus when it was
// last played (epoch seconds, CST-friendly because callers format locally).
type JavHistoryEntry struct {
	models.Jav
	LastWatchedAt int64 `json:"last_watched_at"`
	TotalSeconds  int64 `json:"total_seconds"`
}

// ListJavWatchHistory returns titles ordered by their most recent playback,
// newest first. jav_watch_log keeps one row per title per day, so the newest
// updated_at is "when it was last played".
func (store *Store) ListJavWatchHistory(ctx context.Context, limit int) ([]JavHistoryEntry, error) {
	if limit <= 0 || limit > 500 {
		limit = 200
	}
	type row struct {
		JavID        int64
		LastWatched  int64
		TotalSeconds int64
	}
	var rows []row
	if err := store.conn.WithContext(ctx).
		Raw(`SELECT jav_id AS jav_id,
		            MAX(CAST(strftime('%s', COALESCE(updated_at, created_at)) AS INTEGER)) AS last_watched,
		            SUM(seconds) AS total_seconds
		       FROM jav_watch_log
		      GROUP BY jav_id
		      ORDER BY last_watched DESC
		      LIMIT ?`, limit).
		Scan(&rows).Error; err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return nil, nil
	}
	ids := make([]int64, 0, len(rows))
	meta := make(map[int64]row, len(rows))
	for _, r := range rows {
		ids = append(ids, r.JavID)
		meta[r.JavID] = r
	}
	var items []models.Jav
	if err := store.conn.WithContext(ctx).
		Preload("Studio").Preload("Idols").Preload("Series").
		Where("id IN ?", ids).Find(&items).Error; err != nil {
		return nil, err
	}
	if err := store.attachJavLocationVideos(ctx, items, nil); err != nil {
		return nil, err
	}
	byID := make(map[int64]models.Jav, len(items))
	for _, item := range items {
		byID[item.ID] = item
	}
	out := make([]JavHistoryEntry, 0, len(rows))
	for _, r := range rows {
		item, ok := byID[r.JavID]
		if !ok {
			continue
		}
		out = append(out, JavHistoryEntry{Jav: item, LastWatchedAt: r.LastWatched, TotalSeconds: r.TotalSeconds})
	}
	return out, nil
}
