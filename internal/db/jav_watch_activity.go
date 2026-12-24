package db

import (
	"context"
	"time"
)

type JavWatchActivityHour struct {
	Weekday int `json:"weekday"`
	Hour    int `json:"hour"`
	Count   int `json:"count"`
}

func parseWatchActivityTime(s string) (time.Time, bool) {
	if s == "" {
		return time.Time{}, false
	}
	for _, layout := range []string{time.RFC3339Nano, "2006-01-02 15:04:05.999999999-07:00", "2006-01-02T15:04:05.999999999-07:00"} {
		if tm, err := time.Parse(layout, s); err == nil {
			return tm, true
		}
	}
	for _, layout := range []string{"2006-01-02 15:04:05.999999999", "2006-01-02 15:04:05"} {
		if tm, err := time.ParseInLocation(layout, s, watchZone); err == nil {
			return tm, true
		}
	}
	return time.Time{}, false
}

// JavWatchActivityHours reads JavBoss's own watch log (jav_watch_log.updated_at),
// takes each work's latest watch timestamp, converts to Beijing time (watchZone)
// and buckets into (weekday Mon=0..Sun=6, hour 0..23). Returns non-zero cells and
// the total number of distinct works with watch records.
func (store *Store) JavWatchActivityHours(ctx context.Context) ([]JavWatchActivityHour, int64, error) {
	var rows []struct {
		JavID  int64  `gorm:"column:jav_id"`
		LastAt string `gorm:"column:last_at"`
	}
	if err := store.conn.WithContext(ctx).
		Table("jav_watch_log").
		Select("jav_id, CAST(MAX(updated_at) AS TEXT) AS last_at").
		Group("jav_id").
		Scan(&rows).Error; err != nil {
		return nil, 0, err
	}
	var matrix [7][24]int
	var total int64
	for _, r := range rows {
		tm, ok := parseWatchActivityTime(r.LastAt)
		if !ok {
			continue
		}
		local := tm.In(watchZone)
		wd := (int(local.Weekday()) + 6) % 7
		matrix[wd][local.Hour()]++
		total++
	}
	out := make([]JavWatchActivityHour, 0)
	for w := 0; w < 7; w++ {
		for h := 0; h < 24; h++ {
			if matrix[w][h] > 0 {
				out = append(out, JavWatchActivityHour{Weekday: w, Hour: h, Count: matrix[w][h]})
			}
		}
	}
	return out, total, nil
}
