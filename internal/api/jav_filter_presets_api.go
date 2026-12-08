package api

import (
	"encoding/json"
	"net/http"
	"strings"

	dbpkg "javboss/internal/db"
	"javboss/internal/common/logging"

	"github.com/gin-gonic/gin"
)

const javFilterPresetsKey = "jav_filter_presets"
const maxJavFilterPresets = 50
const maxJavFilterPresetsBytes = 256 * 1024

type javFilterPreset struct {
	ID    string          `json:"id"`
	Name  string          `json:"name"`
	Query json.RawMessage `json:"query"`
}

// GET /jav-filter-presets
func getJavFilterPresets(c *gin.Context) {
	cfg, err := dbpkg.Default().ListConfig(c.Request.Context())
	if err != nil {
		logging.Error("load filter presets error: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "加载预设失败", "Failed to load presets")
		return
	}
	presets := []javFilterPreset{}
	if raw := strings.TrimSpace(cfg[javFilterPresetsKey]); raw != "" {
		if err := json.Unmarshal([]byte(raw), &presets); err != nil {
			logging.Error("decode filter presets error: %v", err)
			presets = []javFilterPreset{}
		}
	}
	c.JSON(http.StatusOK, gin.H{"presets": presets})
}

// PUT /jav-filter-presets
func updateJavFilterPresets(c *gin.Context) {
	var req struct {
		Presets []javFilterPreset `json:"presets"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondLocalizedError(c, http.StatusBadRequest, "预设格式不正确", "Invalid preset payload")
		return
	}
	if len(req.Presets) > maxJavFilterPresets {
		respondLocalizedError(c, http.StatusBadRequest, "预设数量超限", "Too many presets")
		return
	}
	cleaned := make([]javFilterPreset, 0, len(req.Presets))
	for _, p := range req.Presets {
		id := strings.TrimSpace(p.ID)
		name := strings.TrimSpace(p.Name)
		if id == "" || name == "" {
			continue
		}
		if len([]rune(name)) > 40 {
			name = string([]rune(name)[:40])
		}
		cleaned = append(cleaned, javFilterPreset{ID: id, Name: name, Query: p.Query})
	}
	blob, err := json.Marshal(cleaned)
	if err != nil || len(blob) > maxJavFilterPresetsBytes {
		respondLocalizedError(c, http.StatusBadRequest, "预设内容过大", "Preset payload too large")
		return
	}
	if err := dbpkg.Default().UpsertConfig(c.Request.Context(), map[string]string{javFilterPresetsKey: string(blob)}); err != nil {
		logging.Error("save filter presets error: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "保存预设失败", "Failed to save presets")
		return
	}
	c.JSON(http.StatusOK, gin.H{"presets": cleaned})
}
