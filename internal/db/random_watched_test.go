package db

import (
	"context"
	"testing"
	"time"

	"javboss/internal/models"
)

func TestSearchJavRandomRespectsWatchedFilter(t *testing.T) {
	deps := newTestDependencies()
	db := openTestDB(deps, t)
	ctx := context.Background()
	now := time.Unix(1710000000, 0).UTC()

	dir := models.Directory{Path: "/tmp/random-watched-media"}
	if err := db.Create(&dir).Error; err != nil {
		t.Fatalf("create directory: %v", err)
	}
	javs := []models.Jav{
		{Code: "RND-001", Title: "Watched A", WatchedMS: 1000, FetchedAt: now},
		{Code: "RND-002", Title: "Watched B", WatchedMS: 2000, FetchedAt: now},
		{Code: "RND-003", Title: "Fresh A", FetchedAt: now},
		{Code: "RND-004", Title: "Fresh B", FetchedAt: now},
	}
	if err := db.Create(&javs).Error; err != nil {
		t.Fatalf("create javs: %v", err)
	}
	videos := make([]models.Video, 0, len(javs))
	for index := range javs {
		videos = append(videos, models.Video{
			DirectoryID: dir.ID,
			Path:        "rnd-" + javs[index].Code + ".mp4",
			Filename:    "rnd-" + javs[index].Code + ".mp4",
			Fingerprint: "fp-random-watched-" + javs[index].Code,
			JavID:       &javs[index].ID,
			ModifiedAt:  now,
		})
	}
	if err := db.Create(&videos).Error; err != nil {
		t.Fatalf("create videos: %v", err)
	}
	createVideoLocationsForVideos(t, db, videos...)

	seed := int64(4242)
	items, total, err := deps.store.SearchJavWithPrefixFilters(ctx, nil, nil, "", "", "random", 20, 0, &seed, nil, JavSearchFilters{
		StudioID: -1,
		Watched:  "unwatched",
	})
	if err != nil {
		t.Fatalf("random search: %v", err)
	}
	if total != 2 || len(items) != 2 {
		t.Fatalf("random unwatched total = %d items = %d, want 2", total, len(items))
	}
	for _, item := range items {
		if item.WatchedMS != 0 {
			t.Fatalf("random unwatched returned watched work %s (%d ms)", item.Code, item.WatchedMS)
		}
	}
}
