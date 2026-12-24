package api

import (
	"net/http"

	"github.com/gin-gonic/gin"

	dbpkg "javboss/internal/db"
)

// GET /jav/stats/watch-time-activity aggregates JavBoss's own watch records by
// last-watched weekday and hour (Beijing time). It never reads Peach's ledger.
func getJavWatchTimeActivity(c *gin.Context) {
	store := dbpkg.Default()
	if store == nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"ok": false, "error": "database unavailable"})
		return
	}
	hours, total, err := store.JavWatchActivityHours(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"ok": false, "error": err.Error()})
		return
	}
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, gin.H{
		"ok":                true,
		"total":             total,
		"activity_hours":    hours,
		"activity_timezone": "UTC+08:00",
	})
}
