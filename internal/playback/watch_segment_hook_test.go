package playback

import (
	"context"
	"errors"
	"testing"
	"time"
)

func TestSessionsSegmentTracker(t *testing.T) {
	s := NewSessions(func(context.Context, int64, int64, int64) error { return nil })
	now := time.Date(2026, 12, 24, 22, 0, 0, 0, time.UTC)
	s.now = func() time.Time { return now }

	type call struct {
		videoID, javID, delta int64
	}
	var calls []call
	s.SetSegmentTracker(func(ctx context.Context, id string, videoID, javID, deltaMS int64, ts time.Time) error {
		calls = append(calls, call{videoID, javID, deltaMS})
		return errors.New("simulated tracker failure must not fail playback")
	})

	sid, err := s.Create(55, 66)
	if err != nil {
		t.Fatalf("create session: %v", err)
	}
	now = now.Add(10 * time.Second)
	if err := s.Report(context.Background(), sid, 55, 10000); err != nil {
		t.Fatalf("report 1 failed due to tracker: %v", err)
	}
	now = now.Add(10 * time.Second)
	if err := s.Report(context.Background(), sid, 55, 25000); err != nil {
		t.Fatalf("report 2 failed: %v", err)
	}
	// Duplicate checkpoint -> no extra tracker call.
	if err := s.Report(context.Background(), sid, 55, 25000); err != nil {
		t.Fatalf("duplicate report failed: %v", err)
	}
	if len(calls) != 2 || calls[0].delta != 10000 || calls[1].delta != 15000 || calls[1].javID != 66 || calls[1].videoID != 55 {
		t.Fatalf("unexpected tracker calls: %+v", calls)
	}
}
