package db

import (
	"path/filepath"
	"testing"
	"time"

	"javboss/internal/models"
)

func TestJavWatchActivityHoursFromOwnLogs(t *testing.T) {
	gdb, err := Open(filepath.Join(t.TempDir(), "watchact.db"))
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	sqlDB, _ := gdb.DB()
	defer sqlDB.Close()

	// 2026-12-20 is Sunday. 16:00 UTC Sunday = 2026-12-21 00:00 Monday in Beijing -> wd=0, hour=0.
	utc1 := time.Date(2026, 12, 20, 16, 0, 0, 0, time.UTC)
	// 2026-12-19 11:00 UTC Saturday = 2026-12-19 19:00 Saturday Beijing -> wd=5, hour=19.
	utc2 := time.Date(2026, 12, 19, 11, 0, 0, 0, time.UTC)
	rows := []models.JavWatchLog{
		{JavID: 101, WatchedOn: time.Date(2026, 12, 20, 0, 0, 0, 0, watchZone), Seconds: 10, CreatedAt: utc1, UpdatedAt: utc1},
		{JavID: 102, WatchedOn: time.Date(2026, 12, 19, 0, 0, 0, 0, watchZone), Seconds: 10, CreatedAt: utc2, UpdatedAt: utc2},
		{JavID: 102, WatchedOn: time.Date(2026, 12, 21, 0, 0, 0, 0, watchZone), Seconds: 10, CreatedAt: utc1, UpdatedAt: utc1.Add(time.Hour)},
	}
	for _, r := range rows {
		if err := gdb.Create(&r).Error; err != nil {
			t.Fatalf("create log: %v", err)
		}
	}
	store := NewStore(gdb)
	hours, total, err := store.JavWatchActivityHours(t.Context())
	if err != nil {
		t.Fatalf("JavWatchActivityHours: %v", err)
	}
	if total != 2 {
		t.Fatalf("total distinct works = %d, want 2", total)
	}
	sum := 0
	found := map[[2]int]int{}
	for _, h := range hours {
		found[[2]int{h.Weekday, h.Hour}] = h.Count
		sum += h.Count
	}
	// jav 101 latest: Mon 00:00 (wd=0,h=0); jav 102 latest: Mon 01:00 (wd=0,h=1)
	if found[[2]int{0, 0}] != 1 || found[[2]int{0, 1}] != 1 {
		t.Fatalf("buckets mismatch: %+v", found)
	}
	if sum != 2 {
		t.Fatalf("bucket sum = %d, want 2", sum)
	}
}
