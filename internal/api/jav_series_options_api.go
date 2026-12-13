package api

import (
	"net/http"

	"github.com/gin-gonic/gin"

	"javboss/internal/common/logging"
	dbpkg "javboss/internal/db"
)

// GET /jav/series/options accepts search (original or translated name), limit
// and offset. Unlike /jav/series it includes editable series that have no
// visible works, so the JAV edit assistant can resolve a series the browser
// extension typed by hand even before a title is linked to it.
func listJavSeriesOptions(c *gin.Context) {
	items, total, err := dbpkg.Default().ListJavSeriesOptions(c.Request.Context(),
		c.Query("search"), queryInt(c, "limit", 100), queryInt(c, "offset", 0))
	if err != nil {
		logging.Error("list jav series options: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "加载系列选项失败", "Failed to load series options")
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items, "total": total})
}
