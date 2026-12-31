package api

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"

	"javboss/internal/common/logging"
	dbpkg "javboss/internal/db"
)

// parseJavIdolFavoriteGroupID is split out of the upstream jav_idol_api.go so
// dev's customized copy of that file does not need to be touched when porting
// the sidebar endpoint.
func parseJavIdolFavoriteGroupID(c *gin.Context) (int64, bool) {
	raw := strings.TrimSpace(c.Query("favorite_group_id"))
	if raw == "" {
		return 0, true
	}
	id, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || id <= 0 {
		respondLocalizedError(c, http.StatusBadRequest, "收藏夹 ID 无效", "Invalid favorite group ID")
		return 0, false
	}
	return id, true
}

// listJavIdolSidebar returns idols with visible works, sorted by work count descending.
// Each row may include extra names, pinyin and initials in search_terms for local filtering.
// Optional search matches names and aliases. Optional favorite_group_id limits
// the results to members of that idol favorite group. There is no pagination.
func listJavIdolSidebar(c *gin.Context) {
	favoriteGroupID, ok := parseJavIdolFavoriteGroupID(c)
	if !ok {
		return
	}
	items, err := dbpkg.Default().ListJavIdolSidebar(c.Request.Context(), c.Query("search"), favoriteGroupID, queryBool(c, "solo", true))
	if err != nil {
		logging.Error("list jav idol sidebar: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "加载女优列表失败", "Failed to load idols")
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}
