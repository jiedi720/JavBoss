package db

import (
	"context"
	"testing"

	"javboss/internal/jav/scrape/metadata"
	"javboss/internal/models"
)

func TestApplyJavFieldTagsReplacesProviderTags(t *testing.T) {
	deps := newTestDependencies()
	gdb := openTestDB(deps, t)
	ctx := context.Background()

	jav := &models.Jav{Code: "SSIS-001", Title: "before"}
	if err := gdb.Create(jav).Error; err != nil {
		t.Fatalf("create jav: %v", err)
	}

	oldTags, err := ensureJavTagsTx(gdb, []string{"旧标签"}, metadata.ProviderDMM)
	if err != nil {
		t.Fatalf("seed tag: %v", err)
	}
	if err := replaceJavTagsForProviderTx(gdb, jav.ID, oldTags, metadata.ProviderDMM); err != nil {
		t.Fatalf("seed map: %v", err)
	}

	if _, err := deps.store.ApplyJavField(ctx, jav.ID, "tags", []any{"新标签A", "新标签B"}, metadata.ProviderDMM); err != nil {
		t.Fatalf("apply tags: %v", err)
	}

	// Read the join table directly: GetJav filters by the configured visible
	// providers, which the test environment leaves empty.
	var names []string
	if err := gdb.Table("jav_tag_map m").
		Select("jt.name").
		Joins("JOIN jav_tag jt ON jt.id = m.jav_tag_id").
		Where("m.jav_id = ?", jav.ID).
		Scan(&names).Error; err != nil {
		t.Fatalf("load tag names: %v", err)
	}
	found := make(map[string]bool, len(names))
	for _, name := range names {
		found[name] = true
	}

	if !found["新標籤A"] || !found["新標籤B"] {

		t.Fatalf("tags = %v, want 新標籤A and 新標籤B", found)
	}
	if found["旧标签"] {
		t.Fatalf("old tag survived: %v", found)
	}
}

func TestApplyJavFieldActorsReplacesCast(t *testing.T) {
	deps := newTestDependencies()
	gdb := openTestDB(deps, t)
	ctx := context.Background()

	jav := &models.Jav{Code: "SSIS-002", Title: "before"}
	if err := gdb.Create(jav).Error; err != nil {
		t.Fatalf("create jav: %v", err)
	}

	updated, err := deps.store.ApplyJavField(ctx, jav.ID, "actors", []any{"女優A", "女優B"}, metadata.ProviderDMM)
	if err != nil {
		t.Fatalf("apply actors: %v", err)
	}
	if updated == nil {
		t.Fatal("updated jav is nil")
	}
	names := make(map[string]bool, len(updated.Idols))
	for _, idol := range updated.Idols {
		names[idol.Name] = true
	}
	if !names["女優A"] || !names["女優B"] {
		t.Fatalf("actors = %v, want 女優A and 女優B", names)
	}
}
