package db

import (
	"path/filepath"
	"testing"
)

func TestListJavDeletedRecordsMatchesIdolNamesAndAliases(t *testing.T) {
	gdb, err := Open(filepath.Join(t.TempDir(), "deleted.db"))
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	sqlDB, _ := gdb.DB()
	defer sqlDB.Close()
	store := NewStore(gdb)

	exec := func(sql string, args ...any) {
		t.Helper()
		if err := gdb.Exec(sql, args...).Error; err != nil {
			t.Fatalf("exec %q: %v", sql, err)
		}
	}
	exec(`INSERT INTO jav (id, code, title, favorite_rating) VALUES (1, 'ABC-001', 'some title 明里つむぎ', 1), (2, 'ABC-002', 'plain title', 1)`)
	exec(`INSERT INTO jav_idol (id, name, roman_name, chinese_name, gender) VALUES (9, '明里つむぎ', 'Tsumugi Akari', '明里䌷', 'female')`)
	exec(`INSERT INTO jav_idol_map (jav_id, jav_idol_id) VALUES (1, 9), (2, 9)`)
	exec(`INSERT INTO jav_idol_alias (id, jav_idol_id, alias) VALUES (1, 9, 'あかりつむぎ')`)
	// Only title 1 has an active file; title 2 is a removed record.
	exec(`INSERT INTO directory (id, path, enabled, is_delete, missing) VALUES (1, '/tmp/lib', 1, 0, 0)`)
	exec(`INSERT INTO video (id) VALUES (1)`)
	exec(`INSERT INTO video_location (id, video_id, jav_id, directory_id, relative_path) VALUES (1, 1, 1, 1, 'ABC-001.mp4')`)

	for _, term := range []string{"明里つむぎ", "明里䌷", "Tsumugi Akari", "あかりつむぎ", "ABC-002"} {
		rows, err := store.ListJavDeletedRecords(t.Context(), term, 20)
		if err != nil {
			t.Fatalf("ListJavDeletedRecords(%q): %v", term, err)
		}
		if len(rows) != 1 || rows[0].Code != "ABC-002" {
			t.Fatalf("ListJavDeletedRecords(%q) = %+v, want only ABC-002", term, rows)
		}
	}
	rows, err := store.ListJavDeletedRecords(t.Context(), "", 20)
	if err != nil || len(rows) != 1 || rows[0].Code != "ABC-002" {
		t.Fatalf("unfiltered deleted records = %+v, err=%v, want only ABC-002", rows, err)
	}
}
