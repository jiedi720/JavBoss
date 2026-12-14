package db

import (
	"context"
	"testing"
	"time"

	"javboss/internal/models"
)

// The profile enrichment job looks idols up by name and alias, so the list must
// carry both and skip complete profiles.
func TestListIdolsMissingProfileReturnsNamesAndAliases(t *testing.T) {
	deps := newTestDependencies()
	db := openTestDB(deps, t)
	ctx := context.Background()
	now := time.Unix(1710000000, 0).UTC()

	dir := models.Directory{Path: "/tmp/media"}
	if err := db.Create(&dir).Error; err != nil {
		t.Fatalf("create directory: %v", err)
	}

	needing := models.JavIdol{Name: "Romanized Only", RomanName: ""}
	complete := models.JavIdol{
		Name:        "Complete Idol",
		RomanName:   "Complete Idol",
		ChineseName: "完整偶像",
		HeightCM:    intPtr(160),
		BirthDate:   &now,
		Bust:        intPtr(85),
		Waist:       intPtr(58),
		Hips:        intPtr(88),
		Cup:         intPtr(5),
	}
	if err := db.Create(&needing).Error; err != nil {
		t.Fatalf("create idol: %v", err)
	}
	if err := db.Create(&complete).Error; err != nil {
		t.Fatalf("create idol: %v", err)
	}
	if err := db.Create(&models.JavIdolAlias{JavIdolID: needing.ID, Alias: "岬ななみ"}).Error; err != nil {
		t.Fatalf("create alias: %v", err)
	}

	for _, code := range []string{"DDD-101", "DDD-102"} {
		jav := models.Jav{Code: code, Title: code, FetchedAt: now}
		if err := db.Create(&jav).Error; err != nil {
			t.Fatalf("create jav: %v", err)
		}
		idolID := needing.ID
		if code == "DDD-102" {
			idolID = complete.ID
		}
		if err := db.Create(&models.JavIdolMap{JavID: jav.ID, JavIdolID: idolID}).Error; err != nil {
			t.Fatalf("create idol map: %v", err)
		}
		video := models.Video{
			DirectoryID: dir.ID,
			Path:        code + ".mp4",
			Filename:    code + ".mp4",
			Fingerprint: "fp-" + code,
			JavID:       int64Ptr(jav.ID),
			ModifiedAt:  now,
		}
		if err := db.Create(&video).Error; err != nil {
			t.Fatalf("create video: %v", err)
		}
		createVideoLocationsForVideos(t, db, video)
	}

	idols, err := deps.store.ListIdolsMissingProfile(ctx)
	if err != nil {
		t.Fatalf("ListIdolsMissingProfile: %v", err)
	}
	if len(idols) != 1 {
		t.Fatalf("idols = %+v, want only the incomplete profile", idols)
	}
	if idols[0].ID != needing.ID || idols[0].Name != "Romanized Only" {
		t.Fatalf("idol = %+v, want id %d name %q", idols[0], needing.ID, "Romanized Only")
	}
	if len(idols[0].Aliases) != 1 || idols[0].Aliases[0] != "岬ななみ" {
		t.Fatalf("aliases = %v, want the stored alias", idols[0].Aliases)
	}
}
