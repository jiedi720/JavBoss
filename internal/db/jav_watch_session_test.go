package db

import (
	"path/filepath"
	"testing"
	"time"
)

func TestJavWatchSessionSegments(t *testing.T) {
	gdb, err := Open(filepath.Join(t.TempDir(), "watch_session.db"))
	if err != nil {
		t.Fatalf("open test db: %v", err)
	}
	sqlDB, _ := gdb.DB()
	defer sqlDB.Close()

	store := NewStore(gdb)
	ctx := t.Context()
	base := time.Date(2026, 12, 24, 21, 3, 0, 0, watchZone)

	// First segment: 30s watched ending at 21:03:00 (started 21:02:30).
	if err := store.RecordJavWatchSegment(ctx, 101, 7, base, 30000); err != nil {
		t.Fatalf("seg 1: %v", err)
	}
	// 10s later, +10s watched -> same segment (total 40s, ended 21:03:10).
	if err := store.RecordJavWatchSegment(ctx, 101, 7, base.Add(10*time.Second), 10000); err != nil {
		t.Fatalf("seg 1 extend: %v", err)
	}
	// 30 minutes later, +15s watched -> new segment.
	later := base.Add(31 * time.Minute)
	if err := store.RecordJavWatchSegment(ctx, 101, 7, later, 15000); err != nil {
		t.Fatalf("seg 2: %v", err)
	}
	// Different title same day.
	if err := store.RecordJavWatchSegment(ctx, 102, 8, base.Add(time.Minute), 20000); err != nil {
		t.Fatalf("other jav: %v", err)
	}

	segs, err := store.JavWatchSegmentsForDay(ctx, "2026-12-24", []int64{101, 102})
	if err != nil {
		t.Fatalf("segments for day: %v", err)
	}
	if len(segs[101]) != 2 || len(segs[102]) != 1 {
		t.Fatalf("unexpected segment counts: %+v", segs)
	}
	s0, s1 := segs[101][0], segs[101][1]
	if s0.StartAt[11:16] != "21:02" || s0.EndAt[11:16] != "21:03" || s0.DurationSeconds != 40 {
		t.Fatalf("first segment mismatch: %+v", s0)
	}
	if s1.StartAt[11:16] != "21:33" || s1.EndAt[11:16] != "21:34" || s1.DurationSeconds != 15 {
		t.Fatalf("second segment mismatch: %+v", s1)
	}
	if _, err := store.JavWatchSegmentsForDay(ctx, "2026-12-25", []int64{101}); err != nil {
		t.Fatalf("next day query: %v", err)
	}

	// API RecentJavWatchSegments returns newest first.
	recent, err := store.RecentJavWatchSegments(ctx, 101, 10)
	if err != nil || len(recent) != 2 {
		t.Fatalf("recent segments: %v len=%d", err, len(recent))
	}
	if recent[0].StartAt[11:16] != "21:33" {
		t.Fatalf("recent order mismatch: %+v", recent)
	}
}
