package api

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"github.com/gin-gonic/gin"

	dbpkg "javboss/internal/db"
)

// These file names are shared with the host-side trigger (see
// /opt/data/scripts/javboss_1star_cleanup_trigger.sh). JavBoss only writes the
// request file and reads the status file; the actual cleanup is never done
// here.
const (
	oneStarRequestFileName = "javboss_1star_cleanup.request"
	oneStarRunningFileName = "javboss_1star_cleanup.running"
	oneStarStatusFileName  = "javboss_1star_cleanup.status"

	// dev 容器的 /host 是宿主根目录；agent 容器的 /opt/data 挂载自宿主
	// /volume1/docker/hermes-agent/data，两边看到的是同一个目录。
	oneStarDefaultDir = "/host/volume1/docker/hermes-agent/data/javboss_onestar_trigger"
)

// oneStarCleanupStatus is the fixed response shape of the maintenance APIs.
// Timestamps/rcode are numbers, never JSON strings (part of the contract).
type oneStarCleanupStatus struct {
	State       string `json:"state"`
	RequestedAt int64  `json:"requested_at"`
	StartedAt   int64  `json:"started_at"`
	FinishedAt  int64  `json:"finished_at"`
	RC          int    `json:"rc"`
	Summary     string `json:"summary"`
	Progress    int    `json:"progress"`
	Stage       string `json:"stage"`
}

func oneStarCleanupDir() string {
	if dir := os.Getenv("JAVBOSS_ONE_STAR_DIR"); dir != "" {
		return dir
	}
	return oneStarDefaultDir
}

func oneStarRequestPath(dir string) string { return filepath.Join(dir, oneStarRequestFileName) }
func oneStarRunningPath(dir string) string { return filepath.Join(dir, oneStarRunningFileName) }
func oneStarStatusPath(dir string) string  { return filepath.Join(dir, oneStarStatusFileName) }

func oneStarFileExists(path string) bool {
	info, err := os.Stat(path)
	return err == nil && !info.IsDir()
}

// oneStarRequestedAt reads the timestamp from a request file (or from its
// .running rename). A broken/partial file simply yields 0.
func oneStarRequestedAt(path string) int64 {
	data, err := os.ReadFile(path)
	if err != nil {
		return 0
	}
	var req struct {
		RequestedAt int64 `json:"requested_at"`
	}
	if err := json.Unmarshal(data, &req); err != nil {
		return 0
	}
	return req.RequestedAt
}

// loadOneStarCleanupStatus merges the host-written status file with the two
// physical markers (request file / .running file). The markers win when the
// status file lags behind, and a half-written JSON file is tolerated by
// falling back to idle instead of failing the request.
func loadOneStarCleanupStatus(dir string) oneStarCleanupStatus {
	status := oneStarCleanupStatus{State: "idle"}

	if file, err := os.Open(oneStarStatusPath(dir)); err == nil {
		var decoded oneStarCleanupStatus
		decodeErr := json.NewDecoder(file).Decode(&decoded)
		_ = file.Close()
		if decodeErr == nil {
			status = decoded
			if status.State == "" {
				status.State = "idle"
			}
		}
		// A partial/truncated file keeps the idle fallback; we still inspect
		// the markers below so a queued/running job is not hidden.
	}

	runningExists := oneStarFileExists(oneStarRunningPath(dir))
	requestExists := oneStarFileExists(oneStarRequestPath(dir))

	switch {
	case runningExists:
		// Host renamed the request to .running when it picked the job up. A
		// status file still saying queued (or describing the previous run)
		// must not be shown while the job is actually running.
		if status.State == "running" {
			if status.RequestedAt == 0 {
				status.RequestedAt = oneStarRequestedAt(oneStarRunningPath(dir))
			}
			break
		}
		requestedAt := status.RequestedAt
		if requestedAt == 0 {
			requestedAt = oneStarRequestedAt(oneStarRunningPath(dir))
		}
		status = oneStarCleanupStatus{State: "running", RequestedAt: requestedAt}
	case requestExists:
		if status.State == "queued" || status.State == "running" {
			if status.RequestedAt == 0 {
				status.RequestedAt = oneStarRequestedAt(oneStarRequestPath(dir))
			}
			break
		}
		// A fresh request is waiting while the status file still describes an
		// older run: report queued with this request's timestamp only.
		status = oneStarCleanupStatus{
			State:       "queued",
			RequestedAt: oneStarRequestedAt(oneStarRequestPath(dir)),
		}
	}
	// If the status file says running but .running is gone and finished_at is
	// still 0, we intentionally keep it: the host writes the completion state
	// on its next poll.
	return status
}

// getOneStarCleanupStatus reports the current state of the host-side cleanup.
func getOneStarCleanupStatus(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, loadOneStarCleanupStatus(oneStarCleanupDir()))
}

// triggerOneStarCleanup atomically creates the request file the host trigger
// polls for. It never runs any cleanup itself and is idempotent while a job is
// pending.
func triggerOneStarCleanup(c *gin.Context) {
	var body struct {
		Confirm *bool `json:"confirm"`
	}
	if err := json.NewDecoder(c.Request.Body).Decode(&body); err != nil || body.Confirm == nil || !*body.Confirm {
		respondLocalizedError(c, http.StatusBadRequest, "需要明确确认", "Explicit confirmation required")
		return
	}

	dir := oneStarCleanupDir()
	status := loadOneStarCleanupStatus(dir)
	if status.State == "queued" || status.State == "running" ||
		oneStarFileExists(oneStarRequestPath(dir)) || oneStarFileExists(oneStarRunningPath(dir)) {
		c.Header("Cache-Control", "no-store")
		c.JSON(http.StatusOK, status)
		return
	}

	if err := os.MkdirAll(dir, 0755); err != nil {
		respondLocalizedError(c, http.StatusInternalServerError, "写入清理请求失败", "Failed to write the cleanup request")
		return
	}
	requestedAt := time.Now().Unix()
	payload, err := json.Marshal(struct {
		RequestedAt int64  `json:"requested_at"`
		RequestedBy string `json:"requested_by"`
	}{RequestedAt: requestedAt, RequestedBy: "javboss-ui"})
	if err != nil {
		respondLocalizedError(c, http.StatusInternalServerError, "写入清理请求失败", "Failed to write the cleanup request")
		return
	}

	requestPath := oneStarRequestPath(dir)
	// 0644 不是疏忽：后端在 dev 容器里以 root 写，宿主触发器以 uid 10000
	// 读取同一个目录；0600 会让触发器拿到文件却读不出时间戳。
	file, err := os.OpenFile(requestPath, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0644)
	if err != nil {
		if os.IsExist(err) {
			// Lost the race with another request: treat as idempotent rather
			// than overwriting a file the host may already be using.
			c.Header("Cache-Control", "no-store")
			c.JSON(http.StatusOK, loadOneStarCleanupStatus(dir))
			return
		}
		respondLocalizedError(c, http.StatusInternalServerError, "写入清理请求失败", "Failed to write the cleanup request")
		return
	}
	if _, err := file.Write(payload); err != nil {
		_ = file.Close()
		_ = os.Remove(requestPath)
		respondLocalizedError(c, http.StatusInternalServerError, "写入清理请求失败", "Failed to write the cleanup request")
		return
	}
	if err := file.Close(); err != nil {
		_ = os.Remove(requestPath)
		respondLocalizedError(c, http.StatusInternalServerError, "写入清理请求失败", "Failed to write the cleanup request")
		return
	}

	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, oneStarCleanupStatus{State: "queued", RequestedAt: requestedAt})
}

// previewOneStarCleanup only reads the database; it writes no files and starts
// no cleanup. The count uses the same "in library" predicate as the JAV list.
func previewOneStarCleanup(c *gin.Context) {
	count, err := dbpkg.Default().CountOneStarInLibrary(c.Request.Context())
	if err != nil {
		respondLocalizedError(c, http.StatusInternalServerError, "读取 1 星清理预览失败", "Failed to load the one-star cleanup preview")
		return
	}
	items, err := dbpkg.Default().ListOneStarInLibrary(c.Request.Context(), 200)
	if err != nil {
		respondLocalizedError(c, http.StatusInternalServerError, "读取 1 星清理预览失败", "Failed to load the one-star cleanup preview")
		return
	}
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, gin.H{"rating1_in_library": count, "items": items})
}
