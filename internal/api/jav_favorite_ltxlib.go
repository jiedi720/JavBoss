package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"javboss/internal/common/logging"
	dbpkg "javboss/internal/db"
)

// The actual ltxlib call runs in CloakBrowser on the host (Cloudflare Turnstile
// + encrypted API). JavBoss only drops request files in the shared directory and
// a host-side listener writes progress/result back through the callback API.
const ltxlibSyncDefaultDir = "/host/volume1/docker/hermes-agent/data/javboss_ltxlib_sync"

func ltxlibSyncDir() string {
	if dir := os.Getenv("JAVBOSS_LTX_SYNC_DIR"); dir != "" {
		return dir
	}
	return ltxlibSyncDefaultDir
}

func ltxlibRequestFile(entityType string, groupID int64) string {
	return fmt.Sprintf("sync_%s_%d.request", entityType, groupID)
}

func ltxlibRunningFile(entityType string, groupID int64) string {
	return fmt.Sprintf("sync_%s_%d.running", entityType, groupID)
}

func ltxlibDeleteRequestFile(entityType string, groupID int64) string {
	return fmt.Sprintf("delete_%s_%d.request", entityType, groupID)
}

func ltxlibFileExists(path string) bool {
	info, err := os.Stat(path)
	return err == nil && !info.IsDir()
}

type javFavoriteLtxlibSyncRequest struct {
	Action      string                             `json:"action"`
	EntityType  string                             `json:"entity_type"`
	GroupID     int64                              `json:"group_id"`
	Name        string                             `json:"name"`
	Codes       []string                           `json:"codes,omitempty"`
	Idols       []dbpkg.JavFavoriteIdolLtxlibEntry `json:"idols,omitempty"`
	ListID      string                             `json:"list_id,omitempty"`
	EditKey     string                             `json:"edit_key,omitempty"`
	Version     int                                `json:"version,omitempty"`
	Description string                             `json:"description"`
	RequestedAt int64                              `json:"requested_at"`
}

type javFavoriteLtxlibSyncStatus struct {
	EntityType  string `json:"entity_type"`
	GroupID     int64  `json:"group_id"`
	State       string `json:"state"`
	RequestedAt int64  `json:"requested_at"`
	StartedAt   int64  `json:"started_at"`
	FinishedAt  int64  `json:"finished_at"`
	Total       int    `json:"total"`
	Matched     int    `json:"matched"`
	Action      string `json:"action"`
	Message     string `json:"message"`
	Error       string `json:"error"`
}

func ltxlibStatusFromRecord(rec *dbpkg.JavFavoriteLtxlibSyncRecord, entityType string, groupID int64) javFavoriteLtxlibSyncStatus {
	if rec == nil {
		return javFavoriteLtxlibSyncStatus{EntityType: entityType, GroupID: groupID, State: "idle"}
	}
	state := rec.State
	if state == "" {
		state = "idle"
	}
	return javFavoriteLtxlibSyncStatus{
		EntityType:  entityType,
		GroupID:     groupID,
		State:       state,
		RequestedAt: rec.RequestedAt,
		StartedAt:   rec.StartedAt,
		FinishedAt:  rec.FinishedAt,
		Total:       rec.Total,
		Matched:     rec.Matched,
		Action:      rec.Action,
		Message:     rec.Message,
		Error:       rec.Error,
	}
}

func loadLtxlibSyncStatus(ctx context.Context, entityType string, groupID int64) (javFavoriteLtxlibSyncStatus, error) {
	rec, err := dbpkg.Default().GetJavFavoriteLtxlibSync(ctx, entityType, groupID)
	if err != nil {
		return javFavoriteLtxlibSyncStatus{}, err
	}
	status := ltxlibStatusFromRecord(rec, entityType, groupID)
	dir := ltxlibSyncDir()
	runningPath := filepath.Join(dir, ltxlibRunningFile(entityType, groupID))
	requestPath := filepath.Join(dir, ltxlibRequestFile(entityType, groupID))
	if ltxlibFileExists(runningPath) {
		if status.State != "running" {
			status.State = "running"
			if status.StartedAt == 0 {
				if info, err := os.Stat(runningPath); err == nil {
					status.StartedAt = info.ModTime().Unix()
				}
			}
		}
	} else if ltxlibFileExists(requestPath) && status.State != "running" && status.State != "queued" {
		status.State = "queued"
		if status.RequestedAt == 0 {
			if data, err := os.ReadFile(requestPath); err == nil {
				var req javFavoriteLtxlibSyncRequest
				if json.Unmarshal(data, &req) == nil {
					status.RequestedAt = req.RequestedAt
				}
			}
		}
	}
	return status, nil
}

// triggerJavFavoriteLtxlibSyncFor queues one favorite group for sync to ltxlib.
func triggerJavFavoriteLtxlibSyncFor(entityType string) gin.HandlerFunc {
	return func(c *gin.Context) {
		groupID, err := strconv.ParseInt(c.Param("id"), 10, 64)
		if err != nil || groupID <= 0 {
			respondLocalizedError(c, http.StatusBadRequest, "收藏夹 ID 无效", "Invalid favorite group ID")
			return
		}
		if entityType == dbpkg.JavFavoriteEntityIdol {
			// 女优没有独立片单：统一走全局星标同步，禁止旧前端再建女优作品片单。
			respondLocalizedError(c, http.StatusBadRequest, "女优收藏夹请使用标题栏的全局同步", "Use the global sync in the header for favorite actresses")
			return
		}
		ctx := c.Request.Context()
		name, codes, err := dbpkg.Default().GetJavFavoriteGroupLtxlibPayload(ctx, entityType, groupID)
		if err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				respondLocalizedError(c, http.StatusNotFound, "收藏夹不存在", "Favorite group was not found")
				return
			}
			respondLocalizedError(c, http.StatusBadRequest, "读取收藏夹失败", "Failed to load favorite group")
			return
		}
		enqueueJavFavoriteLtxlibSync(c, entityType, groupID, name, codes, nil)
	}
}

// triggerJavFavoriteIdolsLtxlibSync queues the global sync of JavBoss
// favorited actresses to ltxlib actor favorites (stars). ltxlib has no
// actress lists, so nothing is written to /api/lists. The synthetic key
// (entity_type=idol, group_id=0) only tracks status in the sync table.
func triggerJavFavoriteIdolsLtxlibSync(c *gin.Context) {
	ctx := c.Request.Context()
	idols, err := dbpkg.Default().ListJavFavoriteIdolsForLtxlibSync(ctx)
	if err != nil {
		logging.Error("load favorite idols for ltxlib: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "读取收藏女优失败", "Failed to load favorite idols")
		return
	}
	enqueueJavFavoriteLtxlibSync(c, dbpkg.JavFavoriteEntityIdol, 0, "收藏女优", nil, idols)
}

// enqueueJavFavoriteLtxlibSync writes the request file and starts a one-shot
// runner container that hands it to CloakBrowser on the host.
func enqueueJavFavoriteLtxlibSync(c *gin.Context, entityType string, groupID int64, name string, codes []string, idols []dbpkg.JavFavoriteIdolLtxlibEntry) {
	ctx := c.Request.Context()
	isActorSync := entityType == dbpkg.JavFavoriteEntityIdol && groupID == 0
	dir := ltxlibSyncDir()
	requestPath := filepath.Join(dir, ltxlibRequestFile(entityType, groupID))
	runningPath := filepath.Join(dir, ltxlibRunningFile(entityType, groupID))
	status, err := loadLtxlibSyncStatus(ctx, entityType, groupID)
	if err != nil {
		respondLocalizedError(c, http.StatusInternalServerError, "读取同步状态失败", "Failed to load sync status")
		return
	}
	// 已排队/正在跑：幂等返回当前状态，避免重复写请求文件。
	if status.State == "queued" || status.State == "running" || ltxlibFileExists(requestPath) || ltxlibFileExists(runningPath) {
		c.Header("Cache-Control", "no-store")
		c.JSON(http.StatusOK, status)
		return
	}

	rec, err := dbpkg.Default().GetJavFavoriteLtxlibSync(ctx, entityType, groupID)
	if err != nil {
		respondLocalizedError(c, http.StatusInternalServerError, "读取同步状态失败", "Failed to load sync status")
		return
	}
	if rec == nil {
		rec = &dbpkg.JavFavoriteLtxlibSyncRecord{EntityType: entityType, GroupID: groupID}
	}
	now := time.Now().Unix()
	rec.State = "queued"
	rec.RequestedAt = now
	rec.StartedAt = 0
	rec.FinishedAt = 0
	if isActorSync {
		rec.Total = len(idols)
		rec.ListID = ""
		rec.EditKey = ""
		rec.Version = 0
		rec.Message = "已排队，等待同步女优星标到 ltxlib"
	} else {
		rec.Total = len(codes)
		rec.Message = "已排队，等待同步到 ltxlib"
	}
	rec.Matched = 0
	rec.Action = ""
	rec.Error = ""
	if err := dbpkg.Default().SaveJavFavoriteLtxlibSync(ctx, rec); err != nil {
		respondLocalizedError(c, http.StatusInternalServerError, "写入同步状态失败", "Failed to save sync status")
		return
	}

	if err := os.MkdirAll(dir, 0777); err != nil {
		respondLocalizedError(c, http.StatusInternalServerError, "写入同步请求失败", "Failed to write sync request")
		return
	}
	_ = os.Chmod(dir, 0777)
	description := "JavBoss 收藏夹同步"
	action := "sync"
	if isActorSync {
		description = "JavBoss 收藏女优星标同步"
		action = "sync_actors"
	}
	payload := javFavoriteLtxlibSyncRequest{
		Action:      action,
		EntityType:  entityType,
		GroupID:     groupID,
		Name:        name,
		Codes:       codes,
		Idols:       idols,
		ListID:      rec.ListID,
		EditKey:     rec.EditKey,
		Version:     rec.Version,
		Description: description,
		RequestedAt: now,
	}
	data, err := json.Marshal(payload)
	if err != nil {
		respondLocalizedError(c, http.StatusInternalServerError, "写入同步请求失败", "Failed to write sync request")
		return
	}
	// 0644/0777：dev 容器以 root 写，宿主监听器以其他 uid 读取。
	file, err := os.OpenFile(requestPath, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0644)
	if err != nil {
		if os.IsExist(err) {
			c.Header("Cache-Control", "no-store")
			c.JSON(http.StatusOK, status)
			return
		}
		respondLocalizedError(c, http.StatusInternalServerError, "写入同步请求失败", "Failed to write sync request")
		return
	}
	if _, err := file.Write(data); err != nil {
		_ = file.Close()
		_ = os.Remove(requestPath)
		respondLocalizedError(c, http.StatusInternalServerError, "写入同步请求失败", "Failed to write sync request")
		return
	}
	if err := file.Close(); err != nil {
		_ = os.Remove(requestPath)
		respondLocalizedError(c, http.StatusInternalServerError, "写入同步请求失败", "Failed to write sync request")
		return
	}
	// 点击按钮立即拉起一次性的同步容器（跑完自动退出），不再依赖常驻或轮询。
	if err := launchJavFavoriteLtxlibRunner(); err != nil {
		logging.Error("launch ltxlib sync runner: %v", err)
		_ = os.Remove(requestPath)
		rec.State = "failed"
		rec.Message = ""
		rec.Error = "无法启动同步任务，请检查同步环境后重试"
		rec.FinishedAt = time.Now().Unix()
		rec.UpdatedAt = rec.FinishedAt
		_ = dbpkg.Default().SaveJavFavoriteLtxlibSync(ctx, rec)
		respondLocalizedError(c, http.StatusInternalServerError, "启动同步任务失败，请稍后重试", "Failed to start the sync job; try again later")
		return
	}
	// Refresh from DB so callers see the queued state.
	updated, _ := loadLtxlibSyncStatus(ctx, entityType, groupID)
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, updated)
}

// getJavFavoriteIdolsLtxlibSyncStatus returns the global idol-favorites sync status.
func getJavFavoriteIdolsLtxlibSyncStatus(c *gin.Context) {
	status, err := loadLtxlibSyncStatus(c.Request.Context(), dbpkg.JavFavoriteEntityIdol, 0)
	if err != nil {
		respondLocalizedError(c, http.StatusInternalServerError, "读取同步状态失败", "Failed to load sync status")
		return
	}
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, status)
}

// getJavFavoriteLtxlibSyncStatusFor returns the last/current sync status.
func getJavFavoriteLtxlibSyncStatusFor(entityType string) gin.HandlerFunc {
	return func(c *gin.Context) {
		groupID, err := strconv.ParseInt(c.Param("id"), 10, 64)
		if err != nil || groupID <= 0 {
			respondLocalizedError(c, http.StatusBadRequest, "收藏夹 ID 无效", "Invalid favorite group ID")
			return
		}
		status, err := loadLtxlibSyncStatus(c.Request.Context(), entityType, groupID)
		if err != nil {
			respondLocalizedError(c, http.StatusInternalServerError, "读取同步状态失败", "Failed to load sync status")
			return
		}
		c.Header("Cache-Control", "no-store")
		c.JSON(http.StatusOK, status)
	}
}

// recordJavFavoriteLtxlibSyncResult is called by the host listener when a sync
// starts/finishes. It persists the ltxlib list id/editKey for future updates.
func recordJavFavoriteLtxlibSyncResult(c *gin.Context) {
	var body struct {
		EntityType string `json:"entity_type"`
		GroupID    int64  `json:"group_id"`
		State      string `json:"state"`
		ListID     string `json:"list_id"`
		EditKey    string `json:"edit_key"`
		Version    int    `json:"version"`
		Total      int    `json:"total"`
		Matched    int    `json:"matched"`
		Action     string `json:"action"`
		Message    string `json:"message"`
		Error      string `json:"error"`
		StartedAt  int64  `json:"started_at"`
		FinishedAt int64  `json:"finished_at"`
		Deleted    bool   `json:"deleted"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		respondLocalizedError(c, http.StatusBadRequest, "同步结果无效", "Invalid sync result")
		return
	}
	if !isLtxlibFavoriteEntityName(body.EntityType) || body.GroupID < 0 ||
		(body.GroupID == 0 && body.EntityType != dbpkg.JavFavoriteEntityIdol) {
		respondLocalizedError(c, http.StatusBadRequest, "同步结果无效", "Invalid sync result")
		return
	}
	ctx := c.Request.Context()
	if body.Deleted {
		if err := dbpkg.Default().DeleteJavFavoriteLtxlibSync(ctx, body.EntityType, body.GroupID); err != nil {
			respondLocalizedError(c, http.StatusInternalServerError, "保存同步结果失败", "Failed to save sync result")
			return
		}
		c.JSON(http.StatusOK, gin.H{"ok": true})
		return
	}
	rec, err := dbpkg.Default().GetJavFavoriteLtxlibSync(ctx, body.EntityType, body.GroupID)
	if err != nil {
		respondLocalizedError(c, http.StatusInternalServerError, "读取同步状态失败", "Failed to load sync status")
		return
	}
	if rec == nil {
		rec = &dbpkg.JavFavoriteLtxlibSyncRecord{EntityType: body.EntityType, GroupID: body.GroupID}
	}
	if body.State == "" {
		body.State = "done"
	}
	rec.State = body.State
	if body.ListID != "" {
		if rec.ListID != body.ListID {
			rec.ListID = body.ListID
			rec.EditKey = body.EditKey
		} else if body.EditKey != "" {
			rec.EditKey = body.EditKey
		}
	}
	if body.Version > 0 {
		rec.Version = body.Version
	}
	rec.StartedAt = body.StartedAt
	rec.FinishedAt = body.FinishedAt
	rec.Total = body.Total
	rec.Matched = body.Matched
	rec.Action = body.Action
	rec.Message = body.Message
	rec.Error = body.Error
	rec.UpdatedAt = time.Now().Unix()
	if err := dbpkg.Default().SaveJavFavoriteLtxlibSync(ctx, rec); err != nil {
		respondLocalizedError(c, http.StatusInternalServerError, "保存同步结果失败", "Failed to save sync result")
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func isLtxlibFavoriteEntityName(entityType string) bool {
	return entityType == dbpkg.JavFavoriteEntityJav || entityType == dbpkg.JavFavoriteEntityIdol
}

// queueJavFavoriteLtxlibDelete mirrors a deleted favorite group by removing its
// ltxlib 片单. Called after the JavBoss group has been deleted.
func queueJavFavoriteLtxlibDelete(ctx context.Context, entityType string, groupID int64) {
	if !isLtxlibFavoriteEntityName(entityType) || groupID <= 0 {
		return
	}
	rec, err := dbpkg.Default().GetJavFavoriteLtxlibSync(ctx, entityType, groupID)
	if err != nil || rec == nil {
		return
	}
	if rec.ListID == "" {
		_ = dbpkg.Default().DeleteJavFavoriteLtxlibSync(ctx, entityType, groupID)
		return
	}
	dir := ltxlibSyncDir()
	if err := os.MkdirAll(dir, 0777); err != nil {
		return
	}
	_ = os.Chmod(dir, 0777)
	payload := javFavoriteLtxlibSyncRequest{
		Action:      "delete",
		EntityType:  entityType,
		GroupID:     groupID,
		ListID:      rec.ListID,
		EditKey:     rec.EditKey,
		RequestedAt: time.Now().Unix(),
	}
	data, err := json.Marshal(payload)
	if err != nil {
		return
	}
	path := filepath.Join(dir, ltxlibDeleteRequestFile(entityType, groupID))
	if err := os.WriteFile(path, data, 0644); err != nil {
		return
	}
	if err := launchJavFavoriteLtxlibRunner(); err != nil {
		logging.Error("launch ltxlib delete runner: %v", err)
	}
	rec.State = "deleting"
	rec.Message = "收藏夹已删除，正在删除 ltxlib 片单"
	rec.Error = ""
	rec.UpdatedAt = time.Now().Unix()
	_ = dbpkg.Default().SaveJavFavoriteLtxlibSync(ctx, rec)
}
