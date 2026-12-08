package api

import (
	"net/http"
	"strconv"

	"github.com/gin-gonic/gin"

	dbpkg "javboss/internal/db"
)

// listJavWatchHistory returns recently played JAV titles, newest first.
func listJavWatchHistory(c *gin.Context) {
	limit := 200
	if raw := c.Query("limit"); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil {
			limit = parsed
		}
	}
	entries, err := dbpkg.Default().ListJavWatchHistory(c.Request.Context(), limit)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "读取播放历史失败"})
		return
	}
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, gin.H{"items": entries})
}
