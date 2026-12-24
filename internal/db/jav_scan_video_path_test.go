package db

import (
	"path/filepath"
	"testing"

	"javboss/internal/models"
)

func TestGetVideoForJavScanIncludesPaths(t *testing.T) {
	gdb, err := Open(filepath.Join(t.TempDir(), "scanpath.db"))
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	sqlDB, _ := gdb.DB()
	defer sqlDB.Close()

	dir := models.Directory{Path: "/host/volume3/G"}
	if err := gdb.Create(&dir).Error; err != nil {
		t.Fatalf("create dir: %v", err)
	}
	video := models.Video{Filename: "clip.mp4", DurationSec: 120}
	if err := gdb.Create(&video).Error; err != nil {
		t.Fatalf("create video: %v", err)
	}
	loc := models.VideoLocation{VideoID: video.ID, DirectoryID: dir.ID, Filename: "clip.mp4", RelativePath: "Cutted/clip.mp4"}
	if err := gdb.Create(&loc).Error; err != nil {
		t.Fatalf("create location: %v", err)
	}

	store := NewStore(gdb)
	got, err := store.GetVideoForJavScan(t.Context(), loc.ID)
	if err != nil || got == nil {
		t.Fatalf("GetVideoForJavScan: %v got=%v", err, got)
	}
	if got.DirectoryPath != "/host/volume3/G" || got.RelativePath != "Cutted/clip.mp4" {
		t.Fatalf("paths mismatch: %+v", got)
	}
}
