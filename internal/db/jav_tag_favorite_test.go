package db

import (
	"errors"
	"path/filepath"
	"testing"

	"gorm.io/gorm"

	"javboss/internal/models"
)

func TestJavTagFavoritePersistence(t *testing.T) {
	gdb, err := Open(filepath.Join(t.TempDir(), "fav.db"))
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	sqlDB, _ := gdb.DB()
	defer sqlDB.Close()
	store := NewStore(gdb)
	ctx := t.Context()

	tag := models.JavTag{Name: "收藏测试标签", IsUser: true}
	if err := gdb.Create(&tag).Error; err != nil {
		t.Fatalf("create tag: %v", err)
	}
	if tag.IsFavorite {
		t.Fatal("new tag should not be favorite by default")
	}

	if err := store.SetJavTagFavorite(ctx, tag.ID, true); err != nil {
		t.Fatalf("set favorite true: %v", err)
	}
	tags, err := store.ListJavTags(ctx, nil)
	if err != nil {
		t.Fatalf("ListJavTags: %v", err)
	}
	found := false
	for _, item := range tags {
		if item.ID == tag.ID {
			found = true
			if !item.IsFavorite || !item.IsUser {
				t.Fatalf("expected IsFavorite true on ListJavTags item: %+v", item)
			}
		}
	}
	if !found {
		t.Fatalf("created user tag not returned by ListJavTags")
	}

	// Unfavorite again
	if err := store.SetJavTagFavorite(ctx, tag.ID, false); err != nil {
		t.Fatalf("set favorite false: %v", err)
	}
	tags, _ = store.ListJavTags(ctx, nil)
	for _, item := range tags {
		if item.ID == tag.ID && item.IsFavorite {
			t.Fatalf("expected IsFavorite false after unfavorite")
		}
	}

	// Nonexistent tag returns record not found
	if err := store.SetJavTagFavorite(ctx, 99999999, true); !errors.Is(err, gorm.ErrRecordNotFound) {
		t.Fatalf("expected ErrRecordNotFound, got %v", err)
	}
}
