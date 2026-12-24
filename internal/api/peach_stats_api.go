package api

import (
	"net/http"

	"github.com/gin-gonic/gin"

	dbpkg "javboss/internal/db"
)

// GET /jav/stats/peach-playback reads play-time aggregates from the Peach container's ledger.
func getPeachPlayStats(c *gin.Context) {
	fresh := c.Query("fresh") == "1"
	stats := dbpkg.LoadPeachPlayStats(c.Request.Context(), fresh)
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, stats)
}
