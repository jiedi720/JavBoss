package api

import (
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
)

// The actress blacklist is maintained outside JavBoss (see
// /opt/data/scripts/actress_filter.py) and exported to a JSON file inside the
// app data directory. The handler serves that file as-is and re-reads it only
// when its mtime changes, so editing the list needs no restart.

var actressBlacklistCache struct {
	sync.Mutex
	path  string
	mtime time.Time
	data  []byte
}

func actressBlacklistJSONPath() string {
	if custom := strings.TrimSpace(os.Getenv("JAVBOSS_ACTRESS_BLACKLIST")); custom != "" {
		return custom
	}
	return "/app/data/actress_blacklist.json"
}

// getActressBlacklist returns the normalized alias keys plus the canonical name
// → aliases mapping. Missing file is not an error: the UI simply marks nobody.
func getActressBlacklist(c *gin.Context) {
	path := actressBlacklistJSONPath()

	actressBlacklistCache.Lock()
	defer actressBlacklistCache.Unlock()

	info, err := os.Stat(path)
	if err != nil {
		c.Header("Cache-Control", "no-store")
		c.JSON(http.StatusOK, gin.H{"keys": []string{}, "canonical": gin.H{}})
		return
	}
	if actressBlacklistCache.path == path && info.ModTime().Equal(actressBlacklistCache.mtime) && len(actressBlacklistCache.data) > 0 {
		c.Header("Cache-Control", "no-store")
		c.Data(http.StatusOK, "application/json; charset=utf-8", actressBlacklistCache.data)
		return
	}
	data, readErr := os.ReadFile(path)
	if readErr != nil {
		c.Header("Cache-Control", "no-store")
		c.JSON(http.StatusOK, gin.H{"keys": []string{}, "canonical": gin.H{}})
		return
	}
	actressBlacklistCache.path = path
	actressBlacklistCache.mtime = info.ModTime()
	actressBlacklistCache.data = data
	c.Header("Cache-Control", "no-store")
	c.Data(http.StatusOK, "application/json; charset=utf-8", data)
}
