package api

import (
	"net/http"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"

	"javboss/internal/common/logging"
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
	// days carries the real per-day totals for the span the list covers, so the
	// history page's day and month sums match the watch calendar.
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, gin.H{"items": entries, "days": javWatchHistoryDays(c, entries)})
}

func javWatchHistoryDays(c *gin.Context, entries []dbpkg.JavHistoryEntry) []dbpkg.JavWatchDay {
	if len(entries) == 0 {
		return []dbpkg.JavWatchDay{}
	}
	loc := time.FixedZone("CST", 8*60*60)
	from, to := "", ""
	for _, entry := range entries {
		if entry.LastWatchedAt <= 0 {
			continue
		}
		key := time.Unix(entry.LastWatchedAt, 0).In(loc).Format("2006-01-02")
		if from == "" || key < from {
			from = key
		}
		if key > to {
			to = key
		}
	}
	if from == "" {
		return []dbpkg.JavWatchDay{}
	}
	days, err := dbpkg.Default().JavWatchDayTotals(c.Request.Context(), from, to)
	if err != nil {
		logging.Error("watch history day totals %s..%s: %v", from, to, err)
		return []dbpkg.JavWatchDay{}
	}
	for i := range days {
		if len(days[i].Date) > 10 {
			days[i].Date = days[i].Date[:10]
		}
	}
	return days
}
