package db

import (
	"context"
	"time"

	"javboss/internal/models"
)

// JavHistoryEntry is one row of the watch history: the title plus when it was
// last played (epoch seconds, CST-friendly because callers format locally).
type JavHistoryEntry struct {
	models.Jav
	LastWatchedAt int64 `json:"last_watched_at"`
	// TotalSeconds is the title's whole watch time; DaySeconds is the part that
	// actually happened on the day it was last played. The page headers use
	// DaySeconds, otherwise a title watched for days lands all of it on the last.
	TotalSeconds  int64  `json:"total_seconds"`
	DaySeconds    int64  `json:"day_seconds"`
	LastWatchedOn string `json:"last_watched_on"`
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
	// Which day each title's last play fell on, and how much was watched that day.
	toDateKey := func(unix int64) string {
		return time.Unix(unix, 0).In(watchZone).Format("2006-01-02")
	}
	type watchDayKey struct {
		javID int64
		day   string
	}
	spanFrom, spanTo := "", ""
	for _, r := range rows {
		key := toDateKey(r.LastWatched)
		if spanFrom == "" || key < spanFrom {
			spanFrom = key
		}
		if key > spanTo {
			spanTo = key
		}
	}
	daySeconds := make(map[watchDayKey]int64, len(rows))
	if spanFrom != "" {
		var logs []struct {
			JavID     int64  `gorm:"column:jav_id"`
			WatchedOn string `gorm:"column:watched_on"`
			Seconds   int64  `gorm:"column:seconds"`
		}
		if err := store.conn.WithContext(ctx).Table("jav_watch_log").
			// The sqlite driver turns a `date` column into a timestamp when it is
			// scanned into a string, so project the day as text first.
			Select("jav_id, substr(CAST(watched_on AS TEXT), 1, 10) AS watched_on, seconds").
			Where("watched_on >= ? AND watched_on <= ?", spanFrom, spanTo).
			Scan(&logs).Error; err != nil {
			return nil, err
		}
		for _, log := range logs {
			daySeconds[watchDayKey{log.JavID, log.WatchedOn}] += log.Seconds
		}
	}
	out := make([]JavHistoryEntry, 0, len(rows))
	for _, r := range rows {
		item, ok := byID[r.JavID]
		if !ok {
			continue
		}
		key := toDateKey(r.LastWatched)
		out = append(out, JavHistoryEntry{
			Jav:           item,
			LastWatchedAt: r.LastWatched,
			TotalSeconds:  r.TotalSeconds,
			DaySeconds:    daySeconds[watchDayKey{r.JavID, key}],
			LastWatchedOn: key,
		})
	}
	return out, nil
}
