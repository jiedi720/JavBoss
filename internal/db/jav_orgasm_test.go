package db

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"

	"javboss/internal/models"

	"gorm.io/gorm"
)

func TestBumpJavOrgasmSemantics(t *testing.T) {
	deps := newTestDependencies()
	gdb := openTestDB(deps, t)
	ctx := context.Background()
	jav := models.Jav{Code: "ORG-001"}
	if err := gdb.Create(&jav).Error; err != nil {
		t.Fatal(err)
	}

	// 第一次 +1：计数 1，时间被写入。
	count, lastAt, err := deps.store.BumpJavOrgasm(ctx, jav.ID, 1)
	if err != nil {
		t.Fatalf("bump +1: %v", err)
	}
	if count != 1 || lastAt <= 0 {
		t.Fatalf("after first bump count=%d lastAt=%d, want count=1 lastAt>0", count, lastAt)
	}

	// 第二次 +1：时间只增不减。
	count, lastAt2, err := deps.store.BumpJavOrgasm(ctx, jav.ID, 1)
	if err != nil {
		t.Fatalf("bump +1 again: %v", err)
	}
	if count != 2 || lastAt2 < lastAt {
		t.Fatalf("after second bump count=%d lastAt=%d, want count=2 lastAt>=%d", count, lastAt2, lastAt)
	}

	// 减到还剩次数：时间保持不动（记的是「最后一次高潮」，撤销不该刷新它）。
	count, keptAt, err := deps.store.BumpJavOrgasm(ctx, jav.ID, -1)
	if err != nil {
		t.Fatalf("bump -1: %v", err)
	}
	if count != 1 || keptAt != lastAt2 {
		t.Fatalf("after decrement count=%d lastAt=%d, want count=1 lastAt=%d", count, keptAt, lastAt2)
	}

	// 减回 0：时间清零，回到「从未记录」。
	count, zeroAt, err := deps.store.BumpJavOrgasm(ctx, jav.ID, -1)
	if err != nil {
		t.Fatalf("bump to zero: %v", err)
	}
	if count != 0 || zeroAt != 0 {
		t.Fatalf("after clearing count=%d lastAt=%d, want 0/0", count, zeroAt)
	}

	// 继续减不允许把计数减成负数（MAX(0, ...) 在 UPDATE 里兜底）。
	count, _, err = deps.store.BumpJavOrgasm(ctx, jav.ID, -1)
	if err != nil {
		t.Fatalf("bump below zero: %v", err)
	}
	if count != 0 {
		t.Fatalf("clamped count=%d, want 0", count)
	}
}

func TestBumpJavOrgasmMissingJav(t *testing.T) {
	deps := newTestDependencies()
	openTestDB(deps, t)
	if _, _, err := deps.store.BumpJavOrgasm(context.Background(), 424242, 1); !errors.Is(err, gorm.ErrRecordNotFound) {
		t.Fatalf("missing jav error = %v, want ErrRecordNotFound", err)
	}
}

func TestJavOrgasmRankingAndFilter(t *testing.T) {
	deps := newTestDependencies()
	gdb := openTestDB(deps, t)
	ctx := context.Background()
	directory := models.Directory{Path: "/tmp/jav-orgasm"}
	if err := gdb.Create(&directory).Error; err != nil {
		t.Fatal(err)
	}
	items := []models.Jav{{Code: "ORG-A"}, {Code: "ORG-B"}, {Code: "ORG-C"}}
	if err := gdb.Create(&items).Error; err != nil {
		t.Fatal(err)
	}
	// 列表查询只认「有有效文件位置」的作品，测试数据要补齐 video/location。
	for index, item := range items {
		video := models.Video{
			DirectoryID: directory.ID,
			Path:        fmt.Sprintf("org-%d.mp4", index),
			Filename:    fmt.Sprintf("org-%d.mp4", index),
			Fingerprint: fmt.Sprintf("org-fp-%d", index),
			JavID:       int64Ptr(item.ID),
			ModifiedAt:  time.Now().UTC(),
		}
		if err := gdb.Create(&video).Error; err != nil {
			t.Fatal(err)
		}
		createVideoLocationsForVideos(t, gdb, video)
	}
	for _, bump := range []struct {
		id    int64
		delta int
	}{{items[0].ID, 1}, {items[1].ID, 3}, {items[1].ID, 1}, {items[2].ID, 2}} {
		if _, _, err := deps.store.BumpJavOrgasm(ctx, bump.id, bump.delta); err != nil {
			t.Fatalf("bump jav %d: %v", bump.id, err)
		}
	}

	rows, err := deps.store.JavOrgasmRanking(ctx, 12)
	if err != nil {
		t.Fatalf("orgasm ranking: %v", err)
	}
	// 只含有记录的 3 部，按次数降序、番号升序。
	if len(rows) != 3 || rows[0].Code != "ORG-B" || rows[0].Count != 4 || rows[1].Code != "ORG-C" || rows[2].Code != "ORG-A" {
		t.Fatalf("ranking rows = %+v", rows)
	}

	min := 2
	list, _, err := deps.store.SearchJavWithPrefixFilters(ctx, nil, nil, "ORG-", "", "orgasm", 10, 0, nil, nil, JavSearchFilters{
		StudioID:  -1,
		OrgasmMin: &min,
	})
	if err != nil {
		t.Fatalf("search with orgasm filter: %v", err)
	}
	if len(list) != 2 || list[0].Code != "ORG-B" || list[1].Code != "ORG-C" {
		t.Fatalf("filtered list = %+v", list)
	}
}
