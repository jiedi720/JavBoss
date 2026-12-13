package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	dbpkg "javboss/internal/db"
	"javboss/internal/models"
)

func v220EditTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	deps := newTestDependencies()
	database, err := dbpkg.Open(filepath.Join(t.TempDir(), "v220-edit.db"))
	if err != nil {
		t.Fatal(err)
	}
	deps.database = database
	deps.bindDatabase(t)
	t.Cleanup(func() {
		if conn, err := database.DB(); err == nil {
			_ = conn.Close()
		}
	})
	return database
}

func TestV220SeriesOptionsIncludeUnlinkedSeries(t *testing.T) {
	database := v220EditTestDB(t)
	rows := []models.JavSeries{
		{Name: "A", ZhName: "第一"},
		{Name: "B", ZhName: "第二"},
		{Name: "C", IsEnglish: true},
	}
	if err := database.Create(&rows).Error; err != nil {
		t.Fatal(err)
	}
	router := gin.New()
	router.GET("/jav/series/options", listJavSeriesOptions)
	for _, tc := range []struct {
		query string
		total int
	}{
		{"limit=1&offset=1", 2},
		{"search=第二", 1},
	} {
		t.Run(tc.query, func(t *testing.T) {
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/jav/series/options?"+tc.query, nil))
			var result struct {
				Items []dbpkg.JavSeriesSummary
				Total int
			}
			if err := json.Unmarshal(rec.Body.Bytes(), &result); err != nil {
				t.Fatal(err)
			}
			if rec.Code != http.StatusOK || result.Total != tc.total || len(result.Items) != 1 || result.Items[0].ID != rows[1].ID || result.Items[0].ZhName != "第二" {
				t.Fatalf("unexpected response: %s", rec.Body.String())
			}
		})
	}
}

func TestV220UpdateJavEditDraft(t *testing.T) {
	database := v220EditTestDB(t)
	item := models.Jav{Code: "ABC-001", Title: "Original"}
	idol := models.JavIdol{Name: "Known"}
	existing := models.JavTag{Name: "Existing"}
	custom := models.JavTag{Name: "Personal", IsUser: true}
	for _, row := range []any{&item, &idol, &existing, &custom} {
		if err := database.Create(row).Error; err != nil {
			t.Fatal(err)
		}
	}
	router := gin.New()
	router.PUT("/jav/items/:id", updateJavItem)

	t.Run("draft names are created on save and merged with IDs", func(t *testing.T) {
		body := fmt.Sprintf(`{
			"title":"Updated", "is_uncensored":false,
			"studio_name":"Studio", "series_name":"Series",
			"idol_ids":[%d], "idol_names":["Known","New"],
			"tag_ids":[%d], "tag_names":["Personal","Added","Added"],
			"scraped_tag_ids":[%d], "scraped_tag_names":["DraftScraped"]
		}`, idol.ID, custom.ID, existing.ID)
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, httptest.NewRequest(http.MethodPut, fmt.Sprintf("/jav/items/%d", item.ID), strings.NewReader(body)))
		if rec.Code != http.StatusOK {
			t.Fatalf("status %d: %s", rec.Code, rec.Body.String())
		}
		var result models.Jav
		if err := json.Unmarshal(rec.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		if result.Title != "Updated" || result.IsUncensored == nil || *result.IsUncensored {
			t.Fatalf("title/movie type not saved: %s", rec.Body.String())
		}
		if result.Studio == nil || result.Studio.Name != "Studio" || result.Series == nil || result.Series.Name != "Series" {
			t.Fatalf("draft studio/series not saved: %s", rec.Body.String())
		}
		names := map[string]bool{}
		for _, v := range result.Idols {
			names[v.Name] = true
		}
		if !names["Known"] || !names["New"] || len(result.Idols) != 2 {
			t.Fatalf("draft idols not merged: %s", rec.Body.String())
		}
		tagNames := map[string]bool{}
		for _, v := range result.Tags {
			tagNames[v.Name] = true
		}
		for _, want := range []string{"Personal", "Added", "Existing", "DraftScraped"} {
			if !tagNames[want] {
				t.Fatalf("tag %q missing: %s", want, rec.Body.String())
			}
		}
	})

	t.Run("failed save rolls back all draft names", func(t *testing.T) {
		badID := int64(424242)
		body := fmt.Sprintf(`{
			"studio_name":"RollbackStudio", "series_name":"RollbackSeries",
			"idol_names":["RollbackIdol"], "tag_ids":[%d], "tag_names":["RollbackTag"]
		}`, badID)
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, httptest.NewRequest(http.MethodPut, fmt.Sprintf("/jav/items/%d", item.ID), strings.NewReader(body)))
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("status %d: %s", rec.Code, rec.Body.String())
		}
		for _, draft := range []struct {
			model any
			name  string
		}{
			{&models.JavStudio{}, "RollbackStudio"},
			{&models.JavSeries{}, "RollbackSeries"},
			{&models.JavIdol{}, "RollbackIdol"},
			{&models.JavTag{}, "RollbackTag"},
		} {
			var count int64
			if err := database.Model(draft.model).Where("name = ?", draft.name).Count(&count).Error; err != nil || count != 0 {
				t.Fatalf("draft %T count=%d err=%v", draft.model, count, err)
			}
		}
	})
}

func TestV220UpdateJavMovieType(t *testing.T) {
	database := v220EditTestDB(t)
	item := models.Jav{Code: "ABC-002"}
	if err := database.Create(&item).Error; err != nil {
		t.Fatal(err)
	}
	router := gin.New()
	router.PUT("/jav/items/:id", updateJavItem)
	for _, tc := range []struct {
		name, body, want string
	}{
		{"uncensored", `{"is_uncensored":true}`, "true"},
		{"unrelated edit keeps type", `{"title":"Another title"}`, "true"},
		{"censored", `{"is_uncensored":false}`, "false"},
		{"unknown", `{"is_uncensored":null}`, "null"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, httptest.NewRequest(http.MethodPut, fmt.Sprintf("/jav/items/%d", item.ID), strings.NewReader(tc.body)))
			var result map[string]json.RawMessage
			if err := json.Unmarshal(rec.Body.Bytes(), &result); err != nil {
				t.Fatal(err)
			}
			if rec.Code != http.StatusOK || string(result["is_uncensored"]) != tc.want {
				t.Fatalf("unexpected response: %s", rec.Body.String())
			}
		})
	}
}
