package db

import (
	"database/sql"
	"path/filepath"
	"testing"
)

func TestPeachLedgerRead(t *testing.T) {
	path := filepath.Join(t.TempDir(), "ledger.db")
	conn, err := sql.Open(registerSQLiteFunctions(), path)
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	defer conn.Close()

	stmts := []string{
		`CREATE TABLE asset (id INTEGER PRIMARY KEY, code TEXT, name TEXT, creator TEXT, play_seconds REAL, duration REAL, max_reached REAL, play_count INTEGER, last_played TEXT)`,
		`CREATE TABLE follow_playback (id INTEGER PRIMARY KEY, play_seconds REAL, last_played REAL)`,
		`INSERT INTO asset (id, code, name, creator, play_seconds, duration, max_reached, play_count, last_played) VALUES
		  (1, 'AAA-001', 't1', 's1', 40.5, 3600, 0.5, 2, '1797143844.5'),
		  (2, 'BBB-002', 't2', 's2', 20.0, 1800, 0.25, 1, '1797140000'),
		  (3, 'CCC-003', 't3', 's3', 0, 1800, 0, 0, NULL)`,
		`INSERT INTO follow_playback (id, play_seconds, last_played) VALUES (1, 10.25, 1797150000)`,
	}
	for _, s := range stmts {
		if _, err := conn.Exec(s); err != nil {
			t.Fatalf("exec: %v", err)
		}
	}
	conn.Close()

	stats, err := readPeachLedger(t.Context(), path)
	if err != nil {
		t.Fatalf("readPeachLedger: %v", err)
	}
	if !stats.OK {
		t.Fatalf("expected ok")
	}
	if stats.LibraryPlaySeconds != 60.5 || stats.OnlinePlaySeconds != 10.25 || stats.PlaySeconds != 70.75 {
		t.Fatalf("play seconds mismatch: %+v", stats)
	}
	if stats.LibraryPlayedItems != 2 || stats.PlayCountTotal != 3 {
		t.Fatalf("counts mismatch: %+v", stats)
	}
	if len(stats.Items) != 2 || stats.Items[0].Code != "AAA-001" {
		t.Fatalf("recent order mismatch: %+v", stats.Items)
	}
	// 1797143844.5 UTC -> Beijing CST (+08:00)
	if stats.LastPlayedAt == "" {
		t.Fatalf("LastPlayedAt empty")
	}
	// 1797143844.5 UTC = Sunday 06:37 UTC -> weekday=6, hour=6 (Python weekday Mon=0).
	foundCell := false
	for _, h := range stats.ActivityHours {
		if h.Weekday == 6 && h.Hour == 6 && h.Count == 1 {
			foundCell = true
		}
	}
	if !foundCell {
		t.Fatalf("activity hours missing Sunday 6:00 UTC cell: %+v", stats.ActivityHours)
	}
}
