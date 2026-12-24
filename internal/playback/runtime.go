package playback

import (
	"context"
	"time"

	dbpkg "javboss/internal/db"
)

var applicationSessions = NewApplicationSessions()

func NewApplicationSessions() *Sessions {
	s := NewSessions(SaveWatchedTime)
	s.SetSegmentTracker(func(ctx context.Context, _ string, videoID, javID int64, deltaMS int64, now time.Time) error {
		return dbpkg.Default().RecordJavWatchSegment(ctx, javID, videoID, now, deltaMS)
	})
	return s
}

func CreateSession(videoID, javID int64) (string, error) {
	return applicationSessions.Create(videoID, javID)
}

func ReportSession(ctx context.Context, id string, videoID, cumulativeMS int64) error {
	return applicationSessions.Report(ctx, id, videoID, cumulativeMS)
}
