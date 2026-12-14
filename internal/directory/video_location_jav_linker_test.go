package directory

import (
	"path/filepath"
	"slices"
	"testing"
	"time"

	"javboss/internal/db"
	"javboss/internal/jav/scrape"
	"javboss/internal/models"
)

func TestJavScrapeCodesForVideo(t *testing.T) {
	for _, tc := range []struct {
		filename, forced          string
		censored, uncensored, all []string
	}{
		// A manual code only fills the censored group; orderedSourcesForCode
		// classifies it, so an uncensored code still gets its own priority list.
		{"ABC-001 DEF-002.mp4", "XYZ-999", []string{"XYZ-999"}, nil, []string{"XYZ-999"}},
		{"IPX-633.mp4", "", []string{"IPX-633"}, []string{"IPX-633"}, []string{"IPX-633"}},
		{"HEYZO-0945.mp4", "", []string{"HEYZO-945"}, []string{"HEYZO-0945"}, []string{"HEYZO-945", "HEYZO-0945"}},
		{"PT-82.mp4", "", []string{"PT-082"}, []string{"PT-82"}, []string{"PT-082", "PT-82"}},
		{"030919_047.mp4", "", nil, []string{"030919_047"}, []string{"030919_047"}},
		{"IPX-714C.mp4", "", []string{"IPX-714", "IPX-714C"}, nil, []string{"IPX-714", "IPX-714C"}},
		{"ABC-001.mp4", "030919_047", []string{"030919_047"}, nil, []string{"030919_047"}},
	} {
		t.Run(tc.filename+"/"+tc.forced, func(t *testing.T) {
			got := javScrapeCodesForVideo(tc.filename, tc.forced)
			if !slices.Equal(got.Censored, tc.censored) || !slices.Equal(got.Uncensored, tc.uncensored) || !slices.Equal(got.All(), tc.all) {
				t.Fatalf("candidates = %+v, all = %v, want %+v", got, got.All(), tc)
			}
		})
	}
}

func TestJavScrapeCodesForVideoFC2(t *testing.T) {
	for _, tc := range []struct{ filename, override string }{
		{"hhd800.com@FC2PPV-0012345.mp4", ""},
		{"FC2-PPV-0012345.mp4", ""},
		{"ABC-001.mp4", "FC2-PPV-0012345"},
		{"ABC-001.mp4", ":manual:fc2ppv0012345"},
		{"ABC-001.mp4", ":manual:FC2_PPV_0012345"},
	} {
		got := javScrapeCodesForVideo(tc.filename, forcedJavScrapeCode(tc.override))
		want := []string{"FC2-PPV-0012345"}
		if !slices.Equal(got.FC2, want) || !slices.Equal(got.All(), want) || len(got.Censored)+len(got.Uncensored) != 0 {
			t.Fatalf("filename=%s override=%s: got %+v, want only FC2 %v", tc.filename, tc.override, got, want)
		}
	}
}

func TestMatchesForcedJavCode(t *testing.T) {
	for _, tc := range []struct {
		linked, forced string
		want           bool
	}{
		{"ABC-001", "abc-001", true},
		{"ABC-002", "ABC-001", false},
		{"", "ABC-001", false},
		// FC2 spellings compare in canonical form.
		{"FC2-PPV-0012345", "FC2_PPV_0012345", true},
		{"fc2ppv0012345", "FC2-PPV-0012345", true},
		// Leading zeros belong to the code; different works stay different.
		{"FC2-PPV-12345", "FC2-PPV-0012345", false},
	} {
		if got := matchesForcedJavCode(tc.linked, tc.forced); got != tc.want {
			t.Errorf("matchesForcedJavCode(%q, %q) = %v, want %v", tc.linked, tc.forced, got, tc.want)
		}
	}
}

func TestForcedJavScrapeCodeSupportsManualOverride(t *testing.T) {
	got := forcedJavScrapeCode(":manual:abc-001")
	if got != "ABC-001" {
		t.Fatalf("forcedJavScrapeCode() = %q, want ABC-001", got)
	}
	if got := forcedJavScrapeCode(":skip"); got != "" {
		t.Fatalf("forcedJavScrapeCode(:skip) = %q, want empty", got)
	}
	if got := forcedJavScrapeCode(""); got != "" {
		t.Fatalf("forcedJavScrapeCode(\"\") = %q, want empty", got)
	}
}

func TestManualFC2LinkOnRescan(t *testing.T) {
	conn, err := db.Open(filepath.Join(t.TempDir(), "scan.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if sqlDB, err := conn.DB(); err == nil {
			_ = sqlDB.Close()
		}
	})
	deps := newTestDependencies()
	deps.database = conn
	deps.bindDatabase(t)

	dir := models.Directory{Path: t.TempDir()}
	video := models.Video{Fingerprint: "manual-fc2"}
	canonical := models.Jav{Code: "FC2-PPV-0012345"}
	different := models.Jav{Code: "FC2-PPV-12345"}
	for _, row := range []any{&dir, &video, &canonical, &different} {
		if err := conn.Create(row).Error; err != nil {
			t.Fatal(err)
		}
	}
	loc, err := db.Default().UpsertVideoLocation(t.Context(), video.ID, dir.ID, "manual.mp4", time.Now())
	if err != nil {
		t.Fatal(err)
	}
	manual, err := db.Default().SaveManualJavInfoAndLinkVideoLocations(t.Context(), &scrape.JavInfo{
		Code: "FC2PPV0012345", Title: "Manual", Provider: scrape.ProviderManualScrape,
	}, video.ID)
	if err != nil || manual == nil {
		t.Fatalf("save manual record: %v", err)
	}

	for _, tc := range []struct {
		name, override string
		linked         *int64
		want           int64
	}{
		{"preserve manual", manual.Code, &manual.ID, manual.ID},
		{"preserve equivalent spelling", "FC2_PPV_0012345", &manual.ID, manual.ID},
		{"respect leading zeros", manual.Code, &different.ID, manual.ID},
		{"prefer exact local code", manual.Code, nil, manual.ID},
		{"fall back to canonical code", "FC2_PPV_0012345", nil, canonical.ID},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if err := conn.Model(&video).UpdateColumn("jav_scrape_override", models.JavScrapeOverrideManualPrefix+tc.override).Error; err != nil {
				t.Fatal(err)
			}
			if err := conn.Model(loc).UpdateColumn("jav_id", tc.linked).Error; err != nil {
				t.Fatal(err)
			}
			if err := processVideoLocationJavLink(t.Context(), loc.ID); err != nil {
				t.Fatal(err)
			}
			got, err := db.Default().GetVideoForJavScan(t.Context(), loc.ID)
			if err != nil || got == nil || got.JavID == nil || *got.JavID != tc.want {
				t.Fatalf("scan result = %+v, err = %v, want jav_id %d", got, err, tc.want)
			}
		})
	}
}
