package api

import (
	"fmt"
	"net/http"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"

	"javboss/internal/common"
	"javboss/internal/common/logging"
	"javboss/internal/jav/scrape/cover"
)

func collectionCoverCode(kind string, id int64) string {
	return fmt.Sprintf("%s-%d", kind, id)
}

func collectionCoverID(c *gin.Context) (int64, bool) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id <= 0 {
		respondLocalizedError(c, http.StatusBadRequest, "ID 无效", "Invalid ID")
		return 0, false
	}
	return id, true
}

func serveCollectionCover(c *gin.Context, kind string) {
	id, ok := collectionCoverID(c)
	if !ok {
		return
	}
	cfg := common.CurrentConfig()
	if cfg == nil {
		respondLocalizedError(c, http.StatusInternalServerError, "应用配置尚未加载", "Application configuration is not loaded")
		return
	}
	c.Header("Cache-Control", "no-cache, must-revalidate")
	if path, found := cover.FindPath(cfg.JavCoverDir, collectionCoverCode(kind, id)); found {
		c.File(path)
		return
	}
	c.Status(http.StatusNotFound)
}

func collectionCoverRoute(kind string, id int64) string {
	if kind == "series" {
		return fmt.Sprintf("/jav/series/%d/cover", id)
	}
	return fmt.Sprintf("/jav/studios/%d/cover", id)
}

func uploadCollectionCover(c *gin.Context, kind string) {
	id, ok := collectionCoverID(c)
	if !ok {
		return
	}
	cfg := common.CurrentConfig()
	if cfg == nil {
		respondLocalizedError(c, http.StatusInternalServerError, "应用配置尚未加载", "Application configuration is not loaded")
		return
	}
	file, err := c.FormFile("file")
	if err != nil {
		respondLocalizedError(c, http.StatusBadRequest, "请选择要上传的封面图片", "Choose a cover image to upload")
		return
	}
	if file.Size <= 0 || file.Size > maxActorCoverBytes {
		respondLocalizedError(c, http.StatusBadRequest, "封面图片需小于 12MB", "The cover image must be smaller than 12MB")
		return
	}
	code := collectionCoverCode(kind, id)
	if err := saveActorCoverFile(cfg.JavCoverDir, code, file); err != nil {
		logging.Error("upload %s cover id=%d: %v", kind, id, err)
		respondLocalizedError(c, http.StatusBadRequest, "保存封面图片失败，请上传 JPG 或 PNG 图片", "Failed to save the cover image; upload a JPG or PNG")
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"cover_url": collectionCoverRoute(kind, id),
		"version":   time.Now().UnixMilli(),
	})
}

func deleteCollectionCover(c *gin.Context, kind string) {
	id, ok := collectionCoverID(c)
	if !ok {
		return
	}
	cfg := common.CurrentConfig()
	if cfg == nil {
		respondLocalizedError(c, http.StatusInternalServerError, "应用配置尚未加载", "Application configuration is not loaded")
		return
	}
	removeActorCoverVariants(cfg.JavCoverDir, collectionCoverCode(kind, id), "")
	c.Status(http.StatusNoContent)
}

func getStudioCover(c *gin.Context)    { serveCollectionCover(c, "studio") }
func getSeriesCover(c *gin.Context)    { serveCollectionCover(c, "series") }
func uploadStudioCover(c *gin.Context) { uploadCollectionCover(c, "studio") }
func uploadSeriesCover(c *gin.Context) { uploadCollectionCover(c, "series") }
func deleteStudioCover(c *gin.Context) { deleteCollectionCover(c, "studio") }
func deleteSeriesCover(c *gin.Context) { deleteCollectionCover(c, "series") }
