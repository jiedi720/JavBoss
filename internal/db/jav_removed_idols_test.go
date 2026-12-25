package db

import (
	"path/filepath"
	"testing"
)

func TestListRemovedJavIdols(t *testing.T) {
	gdb, err := Open(filepath.Join(t.TempDir(), "removed_idols.db"))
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
	exec(`INSERT INTO jav (id, code, title) VALUES (1, 'ABC-001', 'one'), (2, 'ABC-002', 'two'), (3, 'ABC-003', 'three')`)
	exec(`INSERT INTO jav_idol (id, name, roman_name, chinese_name, gender) VALUES
		(10, '明里つむぎ', 'Tsumugi Akari', '明里䌷', 'female'),
		(11, '古川いおり', 'Iori Kogawa', '古川伊织', 'female')`)
	exec(`INSERT INTO jav_idol_map (jav_id, jav_idol_id) VALUES (1, 10), (2, 10), (3, 11)`)
	exec(`INSERT INTO jav_idol_alias (id, jav_idol_id, alias) VALUES (1, 10, '明里纱织')`)
	exec(`INSERT INTO directory (id, path, enabled, is_delete, missing) VALUES (1, '/tmp/lib', 1, 0, 0)`)
	exec(`INSERT INTO video (id) VALUES (1)`)
	exec(`INSERT INTO video_location (id, video_id, jav_id, directory_id, relative_path) VALUES (1, 1, 3, 1, 'ABC-003.mp4')`)

	for _, term := range []string{"明里つむぎ", "明里䌷", "Tsumugi Akari", "明里纱织"} {
		rows, err := store.ListRemovedJavIdols(t.Context(), term, 8)
		if err != nil {
			t.Fatalf("ListRemovedJavIdols(%q): %v", term, err)
		}
		if len(rows) != 1 || rows[0].ID != 10 || rows[0].RemovedCount != 2 {
			t.Fatalf("ListRemovedJavIdols(%q) = %+v, want idol 10 with 2 removed works", term, rows)
		}
	}
	// Active idol with a real file must never appear in the removed section.
	rows, err := store.ListRemovedJavIdols(t.Context(), "古川いおり", 8)
	if err != nil || len(rows) != 0 {
		t.Fatalf("active idol appeared in removed idols: %+v, err=%v", rows, err)
	}
}
