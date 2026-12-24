package models

import "time"

// JavWatchSession records one continuous playback segment with wall-clock start
// and end timestamps so the day detail can show exact HH:MM ranges per title.
// Brief pauses (<=75s between reports) stay in the same row; longer pauses start
// a new row. DurationMS accumulates actual watched milliseconds, not wall span.
type JavWatchSession struct {
	ID         int64     `json:"id" gorm:"primaryKey"`
	JavID      int64     `json:"jav_id" gorm:"not null;index:idx_jav_watch_session_day,priority:2;index:idx_jav_watch_session_jav,priority:1"`
	VideoID    int64     `json:"video_id" gorm:"not null;default:0"`
	WatchedOn  string    `json:"watched_on" gorm:"type:date;not null;index:idx_jav_watch_session_day,priority:1"`
	StartedAt  time.Time `json:"started_at" gorm:"not null;index:idx_jav_watch_session_day,priority:3"`
	EndedAt    time.Time `json:"ended_at" gorm:"not null"`
	DurationMS int64     `json:"duration_ms" gorm:"not null;default:0"`
	CreatedAt  time.Time `json:"created_at"`
	UpdatedAt  time.Time `json:"updated_at"`
}

func (JavWatchSession) TableName() string { return "jav_watch_session" }
