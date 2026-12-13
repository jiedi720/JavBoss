package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"

	dbpkg "javboss/internal/db"
	"javboss/internal/models"
)

const oneStarTestBase = "/jav/maintenance/1star-cleanup"

func oneStarCleanupRouter() *gin.Engine {
	gin.SetMode(gin.TestMode)
	router := gin.New()
	router.GET(oneStarTestBase+"/status", getOneStarCleanupStatus)
	router.POST(oneStarTestBase+"/trigger", triggerOneStarCleanup)
	router.GET(oneStarTestBase+"/preview", previewOneStarCleanup)
	return router
}

func setOneStarCleanupDir(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	t.Setenv("JAVBOSS_ONE_STAR_DIR", dir)
	return dir
}

func oneStarDo(t *testing.T, router *gin.Engine, method, suffix, body string) *httptest.ResponseRecorder {
	t.Helper()
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(method, oneStarTestBase+suffix, strings.NewReader(body))
	request.Header.Set("Content-Type", "application/json")
	router.ServeHTTP(recorder, request)
	return recorder
}

func decodeOneStarStatus(t *testing.T, recorder *httptest.ResponseRecorder) oneStarCleanupStatus {
	t.Helper()
	var status oneStarCleanupStatus
	if err := json.Unmarshal(recorder.Body.Bytes(), &status); err != nil {
		t.Fatalf("decode status %q: %v", recorder.Body.String(), err)
	}
	return status
}

func TestOneStarCleanupRequiresExplicitConfirm(t *testing.T) {
	dir := setOneStarCleanupDir(t)
	router := oneStarCleanupRouter()

	for _, body := range []string{``, `{}`, `{"confirm":false}`, `{"confirm":null}`, `{"confirm":"true"}`, `{"confirm":1}`, `not json`} {
		recorder := oneStarDo(t, router, http.MethodPost, "/trigger", body)
		if recorder.Code != http.StatusBadRequest {
			t.Errorf("body %q: status = %d, want 400; body=%s", body, recorder.Code, recorder.Body.String())
		}
		var messages map[string]string
		if err := json.Unmarshal(recorder.Body.Bytes(), &messages); err != nil {
			t.Fatalf("body %q: decode error response: %v", body, err)
		}
		if messages["error_zh"] != "需要明确确认" || messages["error_en"] != "Explicit confirmation required" {
			t.Errorf("body %q: messages = %#v", body, messages)
		}
	}
	if _, err := os.Stat(filepath.Join(dir, oneStarRequestFileName)); !os.IsNotExist(err) {
		t.Fatalf("unconfirmed trigger must not create a request file, stat err=%v", err)
	}
}

func TestOneStarCleanupTriggerIsIdempotent(t *testing.T) {
	dir := setOneStarCleanupDir(t)
	router := oneStarCleanupRouter()
	requestPath := filepath.Join(dir, oneStarRequestFileName)
	runningPath := filepath.Join(dir, oneStarRunningFileName)
	statusPath := filepath.Join(dir, oneStarStatusFileName)

	first := oneStarDo(t, router, http.MethodPost, "/trigger", `{"confirm":true}`)
	if first.Code != http.StatusOK {
		t.Fatalf("first trigger = %d, want 200; body=%s", first.Code, first.Body.String())
	}
	want := decodeOneStarStatus(t, first)
	if want.State != "queued" || want.RequestedAt <= 0 || want.StartedAt != 0 || want.FinishedAt != 0 || want.RC != 0 || want.Summary != "" {
		t.Fatalf("first trigger status = %#v", want)
	}
	data, err := os.ReadFile(requestPath)
	if err != nil {
		t.Fatalf("read request file: %v", err)
	}
	var request struct {
		RequestedAt int64  `json:"requested_at"`
		RequestedBy string `json:"requested_by"`
	}
	if err := json.Unmarshal(data, &request); err != nil {
		t.Fatalf("decode request file %q: %v", data, err)
	}
	if request.RequestedAt != want.RequestedAt || request.RequestedBy != "javboss-ui" {
		t.Fatalf("request file = %#v, want requested_at=%d requested_by=javboss-ui", request, want.RequestedAt)
	}
	// 宿主触发器以 uid 10000 读、dev 容器后端以 root 写：必须 0644，不是 0600
	if info, err := os.Stat(requestPath); err == nil && info.Mode().Perm() != 0644 {
		t.Errorf("request file mode = %v, want 0644", info.Mode().Perm())
	}

	second := oneStarDo(t, router, http.MethodPost, "/trigger", `{"confirm":true}`)
	if second.Code != http.StatusOK {
		t.Fatalf("second trigger = %d, want 200; body=%s", second.Code, second.Body.String())
	}
	if got := decodeOneStarStatus(t, second); got != want {
		t.Errorf("second trigger status = %#v, want %#v", got, want)
	}
	if data2, err := os.ReadFile(requestPath); err != nil || string(data2) != string(data) {
		t.Errorf("second trigger changed the request file: data=%q err=%v", data2, err)
	}

	// The host renames the request to .running when it takes the job. A further
	// trigger must not recreate the request file.
	if err := os.Rename(requestPath, runningPath); err != nil {
		t.Fatalf("simulate host rename: %v", err)
	}
	third := oneStarDo(t, router, http.MethodPost, "/trigger", `{"confirm":true}`)
	if third.Code != http.StatusOK {
		t.Fatalf("trigger while running = %d, want 200", third.Code)
	}
	if got := decodeOneStarStatus(t, third); got.State != "running" {
		t.Errorf("trigger while running state = %q, want running", got.State)
	}
	if _, err := os.Stat(requestPath); !os.IsNotExist(err) {
		t.Fatalf("trigger recreated the request file while running, stat err=%v", err)
	}

	// A status file saying running also blocks a new request even if the host
	// has removed the .running marker.
	if err := os.WriteFile(statusPath, []byte(`{"state":"running","requested_at":123,"started_at":456,"finished_at":0,"rc":0,"summary":""}`), 0644); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(runningPath); err != nil {
		t.Fatal(err)
	}
	fourth := oneStarDo(t, router, http.MethodPost, "/trigger", `{"confirm":true}`)
	gotFourth := decodeOneStarStatus(t, fourth)
	if fourth.Code != http.StatusOK || gotFourth.State != "running" || gotFourth.RequestedAt != 123 {
		t.Errorf("trigger with running status = %d %#v", fourth.Code, gotFourth)
	}
	if _, err := os.Stat(requestPath); !os.IsNotExist(err) {
		t.Fatalf("trigger wrote a request while status was running, stat err=%v", err)
	}

	// queued status with no physical file is still a pending job.
	if err := os.WriteFile(statusPath, []byte(`{"state":"queued","requested_at":789,"started_at":0,"finished_at":0,"rc":0,"summary":""}`), 0644); err != nil {
		t.Fatal(err)
	}
	fifth := oneStarDo(t, router, http.MethodPost, "/trigger", `{"confirm":true}`)
	gotFifth := decodeOneStarStatus(t, fifth)
	if fifth.Code != http.StatusOK || gotFifth.State != "queued" || gotFifth.RequestedAt != 789 {
		t.Errorf("trigger with queued status = %d %#v", fifth.Code, gotFifth)
	}
	if _, err := os.Stat(requestPath); !os.IsNotExist(err) {
		t.Fatalf("trigger wrote a request while status was queued, stat err=%v", err)
	}
}

func TestOneStarCleanupStatusReading(t *testing.T) {
	dir := setOneStarCleanupDir(t)
	router := oneStarCleanupRouter()
	statusPath := filepath.Join(dir, oneStarStatusFileName)
	requestPath := filepath.Join(dir, oneStarRequestFileName)
	runningPath := filepath.Join(dir, oneStarRunningFileName)

	readStatus := func() oneStarCleanupStatus {
		recorder := oneStarDo(t, router, http.MethodGet, "/status", "")
		if recorder.Code != http.StatusOK {
			t.Fatalf("status = %d, want 200; body=%s", recorder.Code, recorder.Body.String())
		}
		return decodeOneStarStatus(t, recorder)
	}

	// No request and no status file: idle with numeric zeros.
	if got := readStatus(); got != (oneStarCleanupStatus{State: "idle"}) {
		t.Errorf("idle status = %#v", got)
	}

	// A complete status file is returned as-is.
	want := oneStarCleanupStatus{State: "done", RequestedAt: 111, StartedAt: 222, FinishedAt: 333, RC: 7, Summary: "last lines"}
	data, err := json.Marshal(want)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(statusPath, data, 0644); err != nil {
		t.Fatal(err)
	}
	if got := readStatus(); got != want {
		t.Errorf("done status = %#v, want %#v", got, want)
	}

	// .running overrides a lagging queued status; requested_at comes from the
	// status file when available, otherwise from the renamed request file.
	if err := os.WriteFile(statusPath, []byte(`{"state":"queued","requested_at":111,"started_at":0,"finished_at":0,"rc":0,"summary":""}`), 0644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(runningPath, []byte(`{"requested_at":999,"requested_by":"javboss-ui"}`), 0644); err != nil {
		t.Fatal(err)
	}
	if got := readStatus(); got.State != "running" || got.RequestedAt != 111 {
		t.Errorf("running marker + queued status = %#v", got)
	}
	if err := os.WriteFile(statusPath, []byte(`{"state":"queued","requested_at":0,"started_at":0,"finished_at":0,"rc":0,"summary":""}`), 0644); err != nil {
		t.Fatal(err)
	}
	if got := readStatus(); got.State != "running" || got.RequestedAt != 999 {
		t.Errorf("running marker with empty requested_at = %#v", got)
	}
	if err := os.Remove(runningPath); err != nil {
		t.Fatal(err)
	}

	// status=running with no .running marker and finished_at=0 stays running
	// (the host fills in the completion state on its next poll).
	if err := os.WriteFile(statusPath, []byte(`{"state":"running","requested_at":5,"started_at":6,"finished_at":0,"rc":0,"summary":"working"}`), 0644); err != nil {
		t.Fatal(err)
	}
	if got := readStatus(); got.State != "running" || got.StartedAt != 6 || got.Summary != "working" {
		t.Errorf("running without marker = %#v", got)
	}

	// A fresh request file wins over a stale done status, without leaking the
	// previous run's completion fields.
	if err := os.WriteFile(statusPath, []byte(`{"state":"done","requested_at":5,"started_at":6,"finished_at":7,"rc":0,"summary":"old"}`), 0644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(requestPath, []byte(`{"requested_at":42,"requested_by":"javboss-ui"}`), 0644); err != nil {
		t.Fatal(err)
	}
	if got := readStatus(); got.State != "queued" || got.RequestedAt != 42 || got.StartedAt != 0 || got.FinishedAt != 0 || got.Summary != "" {
		t.Errorf("fresh request + stale done status = %#v", got)
	}
}

func TestOneStarCleanupStatusToleratesPartialJSON(t *testing.T) {
	dir := setOneStarCleanupDir(t)
	router := oneStarCleanupRouter()
	statusPath := filepath.Join(dir, oneStarStatusFileName)
	requestPath := filepath.Join(dir, oneStarRequestFileName)

	for _, content := range []string{`{"state":"done","requested_at":`, `{"state":`, `{`, ``, `not json`} {
		if err := os.WriteFile(statusPath, []byte(content), 0644); err != nil {
			t.Fatal(err)
		}
		recorder := oneStarDo(t, router, http.MethodGet, "/status", "")
		if recorder.Code != http.StatusOK {
			t.Fatalf("partial status %q: status = %d, want 200; body=%s", content, recorder.Code, recorder.Body.String())
		}
		got := decodeOneStarStatus(t, recorder)
		if got.State != "idle" {
			t.Errorf("partial status %q = %#v, want idle", content, got)
		}
		if !strings.Contains(recorder.Body.String(), `"requested_at":0`) {
			t.Errorf("partial status %q: timestamps must be numbers, body=%s", content, recorder.Body.String())
		}
	}

	// A partial status file must not hide a queued request either.
	if err := os.WriteFile(requestPath, []byte(`{"requested_at":77,"requested_by":"javboss-ui"}`), 0644); err != nil {
		t.Fatal(err)
	}
	recorder := oneStarDo(t, router, http.MethodGet, "/status", "")
	got := decodeOneStarStatus(t, recorder)
	if recorder.Code != http.StatusOK || got.State != "queued" || got.RequestedAt != 77 {
		t.Errorf("partial status + request = %d %#v", recorder.Code, got)
	}
}

func TestOneStarCleanupPreviewCountsLibraryOneStars(t *testing.T) {
	setOneStarCleanupDir(t)
	deps := newTestDependencies()
	database, err := dbpkg.Open(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("open test database: %v", err)
	}
	deps.database = database
	deps.bindDatabase(t)
	t.Cleanup(func() {
		if sqlDB, dbErr := database.DB(); dbErr == nil {
			_ = sqlDB.Close()
		}
	})

	makeDir := func(path string, enabled, missing, deleted bool) int64 {
		directory := models.Directory{Path: path, AutoScanEnabled: true, AutoScanIntervalMinutes: 1}
		if err := database.Create(&directory).Error; err != nil {
			t.Fatalf("create directory %q: %v", path, err)
		}
		if err := database.Model(&directory).Updates(map[string]any{
			"enabled": enabled, "missing": missing, "is_delete": deleted,
		}).Error; err != nil {
			t.Fatalf("set directory flags %q: %v", path, err)
		}
		return directory.ID
	}
	addTitle := func(code string, rating float64, directoryID int64, withLocation bool) {
		jav := models.Jav{Code: code, FavoriteRating: rating}
		if err := database.Create(&jav).Error; err != nil {
			t.Fatalf("create jav %q: %v", code, err)
		}
		if !withLocation {
			return
		}
		video := models.Video{Fingerprint: "fp-" + code, Size: 1}
		if err := database.Create(&video).Error; err != nil {
			t.Fatalf("create video for %q: %v", code, err)
		}
		javID := jav.ID
		location := models.VideoLocation{
			VideoID:      video.ID,
			DirectoryID:  directoryID,
			RelativePath: code + ".mp4",
			Filename:     code + ".mp4",
			JavID:        &javID,
		}
		if err := database.Create(&location).Error; err != nil {
			t.Fatalf("create location for %q: %v", code, err)
		}
	}

	active := makeDir("/one-star-active", true, false, false)
	disabled := makeDir("/one-star-disabled", false, false, false)
	deleted := makeDir("/one-star-deleted", true, false, true)
	missing := makeDir("/one-star-missing", true, true, false)

	addTitle("ONESTAR-001", 1.0, active, true)   // the only one that counts
	addTitle("ONESTAR-002", 0.5, active, true)   // half star must not count
	addTitle("ONESTAR-003", 1.5, active, true)   // one-and-a-half must not count
	addTitle("ONESTAR-004", 1.0, active, false)  // no in-library file
	addTitle("ONESTAR-005", 1.0, disabled, true) // disabled directory
	addTitle("ONESTAR-006", 1.0, deleted, true)  // deleted directory
	addTitle("ONESTAR-007", 1.0, missing, true)  // missing directory

	router := oneStarCleanupRouter()
	recorder := oneStarDo(t, router, http.MethodGet, "/preview", "")
	if recorder.Code != http.StatusOK {
		t.Fatalf("preview = %d, want 200; body=%s", recorder.Code, recorder.Body.String())
	}
	var payload struct {
		Count int64 `json:"rating1_in_library"`
		Items []struct {
			Code string `json:"code"`
		} `json:"items"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &payload); err != nil {
		t.Fatalf("decode preview %q: %v", recorder.Body.String(), err)
	}
	if payload.Count != 1 {
		t.Errorf("rating1_in_library = %d, want 1; body=%s", payload.Count, recorder.Body.String())
	}
	if len(payload.Items) != 1 || payload.Items[0].Code != "ONESTAR-001" {
		t.Errorf("preview items = %#v, want exactly ONESTAR-001; body=%s", payload.Items, recorder.Body.String())
	}
}
