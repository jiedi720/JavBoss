package db

import (
	"context"
	"errors"
	"time"

	"gorm.io/gorm"

	"javboss/internal/models"
)

// watchSegmentGap merges two reports into one continuous segment only when the
// gap between heartbeats is small. The browser player reports every 10s and
// immediately on pause/close, so >75s silence means playback actually stopped.
const watchSegmentGap = 75 * time.Second

// JavWatchSegmentSummary is the JSON-friendly form of a watch segment. StartAt
// and EndAt are formatted in CST (+08:00) so HH:MM is always the user's local time.
type JavWatchSegmentSummary struct {
	Date            string `json:"date,omitempty"`
	StartAt         string `json:"start_at"`
	EndAt           string `json:"end_at"`
	DurationSeconds int64  `json:"duration_seconds"`
}

func toWatchSegmentSummary(seg models.JavWatchSession) JavWatchSegmentSummary {
	startLocal := seg.StartedAt.In(watchZone)
	endLocal := seg.EndedAt.In(watchZone)
	durationSec := (seg.DurationMS + 500) / 1000
	if durationSec <= 0 && seg.DurationMS > 0 {
		durationSec = 1
	}
	return JavWatchSegmentSummary{
		Date:            watchDateKey(seg.StartedAt),
		StartAt:         startLocal.Format(time.RFC3339),
		EndAt:           endLocal.Format(time.RFC3339),
		DurationSeconds: durationSec,
	}
}

// RecordJavWatchSegment records one heartbeat's watched delta into either the
// active segment (if the last report arrived within watchSegmentGap) or a new row.
func (store *Store) RecordJavWatchSegment(ctx context.Context, javID, videoID int64, now time.Time, deltaMS int64) error {
	if javID <= 0 || deltaMS <= 0 {
		return nil
	}
	if now.IsZero() {
		now = time.Now()
	}
	var last models.JavWatchSession
	err := store.conn.WithContext(ctx).
		Where("jav_id = ?", javID).
		Order("ended_at DESC, id DESC").
		Limit(1).
		Take(&last).Error

	if err == nil {
		gap := now.Sub(last.EndedAt)
		if gap >= 0 && gap <= watchSegmentGap {
			return store.conn.WithContext(ctx).
				Exec(`UPDATE jav_watch_session
					  SET duration_ms = duration_ms + ?, ended_at = ?, updated_at = ?
					  WHERE id = ?`, deltaMS, now, now, last.ID).Error
		}
	}
	if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
		return err
	}

	segStart := now.Add(-time.Duration(deltaMS) * time.Millisecond)
	row := models.JavWatchSession{
		JavID:      javID,
		VideoID:    videoID,
		WatchedOn:  watchDateKey(now),
		StartedAt:  segStart,
		EndedAt:    now,
		DurationMS: deltaMS,
	}
	return store.conn.WithContext(ctx).Create(&row).Error
}

// JavWatchSegmentsForDay returns segments grouped by jav_id for one local day.
func (store *Store) JavWatchSegmentsForDay(ctx context.Context, date string, javIDs []int64) (map[int64][]JavWatchSegmentSummary, error) {
	out := make(map[int64][]JavWatchSegmentSummary, len(javIDs))
	if len(date) != 10 || len(javIDs) == 0 {
		return out, nil
	}
	var rows []models.JavWatchSession
	if err := store.conn.WithContext(ctx).
		Where("watched_on = ? AND jav_id IN ?", date, javIDs).
		Order("started_at ASC, id ASC").
		Find(&rows).Error; err != nil {
		return nil, err
	}
	for _, row := range rows {
		out[row.JavID] = append(out[row.JavID], toWatchSegmentSummary(row))
	}
	return out, nil
}

// RecentJavWatchSegments returns the latest segments of one title (newest first).
func (store *Store) RecentJavWatchSegments(ctx context.Context, javID int64, limit int) ([]JavWatchSegmentSummary, error) {
	if javID <= 0 {
		return []JavWatchSegmentSummary{}, nil
	}
	if limit <= 0 || limit > 200 {
		limit = 20
	}
	var rows []models.JavWatchSession
	if err := store.conn.WithContext(ctx).
		Where("jav_id = ? AND duration_ms > 0", javID).
		Order("ended_at DESC, id DESC").
		Limit(limit).
		Find(&rows).Error; err != nil {
		return nil, err
	}
	out := make([]JavWatchSegmentSummary, 0, len(rows))
	for _, row := range rows {
		out = append(out, toWatchSegmentSummary(row))
	}
	return out, nil
}
