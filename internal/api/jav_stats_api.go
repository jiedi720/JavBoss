package api

import (
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"javboss/internal/common/logging"
	dbpkg "javboss/internal/db"
)

// getJavWatchTrend returns per-day watch time for the last n days (default 30).
func getJavWatchTrend(c *gin.Context) {
	days, err := strconv.Atoi(strings.TrimSpace(c.DefaultQuery("days", "30")))
	if err != nil || days > 3650 {
		days = 30
	}
	rows, err := dbpkg.Default().JavWatchTrend(c.Request.Context(), days)
	if err != nil {
		logging.Error("watch trend: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "读取观看趋势失败", "Failed to load the watch trend")
		return
	}
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, gin.H{"days": rows})
}

// getJavWatchCalendar returns per-day totals for one calendar month.
func getJavWatchCalendar(c *gin.Context) {
	now := time.Now()
	year, err := strconv.Atoi(strings.TrimSpace(c.DefaultQuery("year", strconv.Itoa(now.Year()))))
	if err != nil {
		year = now.Year()
	}
	month, err := strconv.Atoi(strings.TrimSpace(c.DefaultQuery("month", strconv.Itoa(int(now.Month())))))
	if err != nil {
		month = int(now.Month())
	}
	if month < 0 || month > 12 {
		month = int(now.Month())
	}
	rows, err := dbpkg.Default().JavWatchCalendar(c.Request.Context(), year, month)
	if err != nil {
		logging.Error("watch calendar year=%d month=%d: %v", year, month, err)
		respondLocalizedError(c, http.StatusBadRequest, "读取观看日历失败", "Failed to load the watch calendar")
		return
	}
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, gin.H{"year": year, "month": month, "days": rows})
}

// getJavWatchDay lists the titles watched on one day (?date=2026-11-20).
func getJavWatchDay(c *gin.Context) {
	date := strings.TrimSpace(c.Query("date"))
	if len(date) != 10 {
		respondLocalizedError(c, http.StatusBadRequest, "日期无效", "Invalid date")
		return
	}
	rows, err := dbpkg.Default().JavWatchDayDetail(c.Request.Context(), date)
	if err != nil {
		logging.Error("watch day date=%s: %v", date, err)
		respondLocalizedError(c, http.StatusInternalServerError, "读取当日记录失败", "Failed to load that day")
		return
	}
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, gin.H{"date": date, "items": rows})
}

// getJavWatchSessions lists recent exact start/end segments of one title (?jav_id=1&limit=20).
func getJavWatchSessions(c *gin.Context) {
	javID, err := strconv.ParseInt(strings.TrimSpace(c.Query("jav_id")), 10, 64)
	if err != nil || javID <= 0 {
		respondLocalizedError(c, http.StatusBadRequest, "作品 ID 无效", "Invalid JAV id")
		return
	}
	limit, _ := strconv.Atoi(strings.TrimSpace(c.DefaultQuery("limit", "20")))
	rows, err := dbpkg.Default().RecentJavWatchSegments(c.Request.Context(), javID, limit)
	if err != nil {
		logging.Error("watch sessions jav_id=%d: %v", javID, err)
		respondLocalizedError(c, http.StatusInternalServerError, "读取播放时间段失败", "Failed to load watch sessions")
		return
	}
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, gin.H{"jav_id": javID, "items": rows})
}

// getJavWatchRanking returns the titles watched longest in the recent window.
func getJavWatchRanking(c *gin.Context) {
	limit, err := strconv.Atoi(strings.TrimSpace(c.DefaultQuery("limit", "20")))
	if err != nil || limit <= 0 || limit > 100 {
		limit = 20
	}
	rows, err := dbpkg.Default().JavWatchRanking(c.Request.Context(), limit)
	if err != nil {
		logging.Error("watch ranking: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "读取观看排行失败", "Failed to load the ranking")
		return
	}
	// 高潮榜是累计口径，与 limit 参数无关，固定取前 12 条搭车返回，
	// 免得统计页为了它多发一次请求。它是附带数据：读失败只记日志、给空表，
	// 不能把整个观看排行一起拖成 500。
	orgasmRows, err := dbpkg.Default().JavOrgasmRanking(c.Request.Context(), 12)
	if err != nil {
		logging.Error("orgasm ranking: %v", err)
		orgasmRows = []dbpkg.JavOrgasmRankingEntry{}
	}
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, gin.H{"items": rows, "orgasm_ranking": orgasmRows})
}

// getJavIdolWatchRanking returns actresses whose titles were watched longest.
func getJavIdolWatchRanking(c *gin.Context) {
	limit, err := strconv.Atoi(strings.TrimSpace(c.DefaultQuery("limit", "20")))
	if err != nil || limit <= 0 || limit > 100 {
		limit = 20
	}
	rows, err := dbpkg.Default().JavIdolWatchRanking(c.Request.Context(), limit)
	if err != nil {
		logging.Error("idol watch ranking: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "读取女优观看排行失败", "Failed to load the actress ranking")
		return
	}
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, gin.H{"items": rows})
}
