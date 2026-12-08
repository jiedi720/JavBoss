package db

import (
	"context"
	"testing"
	"time"

	"gorm.io/gorm"

	"javboss/internal/models"
)

func TestAppendJavMaleActorsCreatesMaleActorsOnly(t *testing.T) {
	deps := newTestDependencies()
	gdb := openTestDB(deps, t)
	ctx := context.Background()

	female := models.JavIdol{Name: "女优甲", Gender: models.ActorGenderFemale}
	if err := gdb.Create(&female).Error; err != nil {
		t.Fatalf("create female idol: %v", err)
	}
	javRec := models.Jav{Code: "MAL-001", Title: "Male cast work"}
	if err := gdb.Create(&javRec).Error; err != nil {
		t.Fatalf("create jav: %v", err)
	}
	if err := gdb.Create(&models.JavIdolMap{JavID: javRec.ID, JavIdolID: female.ID}).Error; err != nil {
		t.Fatalf("link female idol: %v", err)
	}
	// Only works that are actually in the library are worth enriching.
	if err := createVisibleLocation(gdb, t, &javRec); err != nil {
		t.Fatalf("create visible location: %v", err)
	}
	// A work whose file is gone must not be picked up again.
	fileless := models.Jav{Code: "MAL-002", Title: "File removed work"}
	if err := gdb.Create(&fileless).Error; err != nil {
		t.Fatalf("create fileless jav: %v", err)
	}

	missing, err := deps.store.ListJavsMissingMaleActors(ctx, 10)
	if err != nil {
		t.Fatalf("list missing male actors: %v", err)
	}
	if len(missing) != 1 || missing[0].ID != javRec.ID {
		t.Fatalf("missing male actors = %#v, want only jav %d", missing, javRec.ID)
	}
	for _, item := range missing {
		if item.ID == fileless.ID {
			t.Fatalf("file-less jav %d listed as missing male actors", fileless.ID)
		}
	}

	updated, err := deps.store.AppendJavMaleActors(ctx, javRec.ID, []string{"男优甲", "男优甲", " 男优乙 ", ""})
	if err != nil {
		t.Fatalf("append male actors: %v", err)
	}
	if !updated {
		t.Fatal("append male actors reported no change")
	}

	var males []models.JavIdol
	if err := gdb.Where("gender = ?", models.ActorGenderMale).Order("name ASC").Find(&males).Error; err != nil {
		t.Fatalf("load male actors: %v", err)
	}
	if len(males) != 2 {
		t.Fatalf("male actor count = %d, want 2 (%#v)", len(males), males)
	}

	hasMale, err := deps.store.JavHasMaleActors(ctx, javRec.ID)
	if err != nil || !hasMale {
		t.Fatalf("has male actors = %v err=%v, want true", hasMale, err)
	}

	missing, err = deps.store.ListJavsMissingMaleActors(ctx, 10)
	if err != nil {
		t.Fatalf("list missing male actors after append: %v", err)
	}
	for _, item := range missing {
		if item.ID == javRec.ID {
			t.Fatalf("jav %d still listed as missing male actors", javRec.ID)
		}
	}

	var femaleLinks int64
	if err := gdb.Model(&models.JavIdolMap{}).
		Where("jav_id = ? AND jav_idol_id = ?", javRec.ID, female.ID).
		Count(&femaleLinks).Error; err != nil {
		t.Fatalf("count female links: %v", err)
	}
	if femaleLinks != 1 {
		t.Fatalf("female idol link count = %d, want 1", femaleLinks)
	}

	again, err := deps.store.AppendJavMaleActors(ctx, javRec.ID, []string{"男优甲"})
	if err != nil {
		t.Fatalf("re-append male actors: %v", err)
	}
	if again {
		t.Fatal("re-append of an existing male actor reported a change")
	}
}

// createVisibleLocation gives a JAV row one file inside an active directory so
// the library treats it as visible.
func createVisibleLocation(gdb *gorm.DB, t *testing.T, item *models.Jav) error {
	t.Helper()
	directory := models.Directory{Path: t.TempDir()}
	if err := gdb.Create(&directory).Error; err != nil {
		return err
	}
	video := models.Video{Fingerprint: "male-actor-" + item.Code}
	if err := gdb.Create(&video).Error; err != nil {
		return err
	}
	return gdb.Create(&models.VideoLocation{
		VideoID:      video.ID,
		DirectoryID:  directory.ID,
		RelativePath: item.Code + ".mp4",
		Filename:     item.Code + ".mp4",
		JavID:        &item.ID,
	}).Error
}

func TestAppendJavMaleActorsReclaimsBareFemalePlaceholder(t *testing.T) {
	deps := newTestDependencies()
	gdb := openTestDB(deps, t)
	ctx := context.Background()
	now := time.Unix(1710000000, 0).UTC()

	// A scraped cast list created this name as a female placeholder first.
	placeholder := models.JavIdol{Name: "貞松大輔", Gender: models.ActorGenderFemale}
	if err := gdb.Create(&placeholder).Error; err != nil {
		t.Fatalf("create placeholder: %v", err)
	}
	javRec := models.Jav{Code: "IPZ-941", Title: "Mixed cast", FetchedAt: now}
	if err := gdb.Create(&javRec).Error; err != nil {
		t.Fatalf("create jav: %v", err)
	}
	if err := createVisibleLocation(gdb, t, &javRec); err != nil {
		t.Fatalf("create location: %v", err)
	}

	if _, err := deps.store.AppendJavMaleActors(ctx, javRec.ID, []string{"貞松大輔"}); err != nil {
		t.Fatalf("append male actors: %v", err)
	}

	var rows []models.JavIdol
	if err := gdb.Where("name = ?", "貞松大輔").Find(&rows).Error; err != nil {
		t.Fatalf("load actors: %v", err)
	}
	if len(rows) != 1 {
		t.Fatalf("actor rows = %d, want 1 (placeholder should be reused)", len(rows))
	}
	if rows[0].Gender != models.ActorGenderMale {
		t.Fatalf("gender = %q, want male", rows[0].Gender)
	}
	if rows[0].ID != placeholder.ID {
		t.Fatalf("reused id = %d, want %d", rows[0].ID, placeholder.ID)
	}
}
