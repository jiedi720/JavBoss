package api

import (
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"javboss/internal/common/logging"
	dbpkg "javboss/internal/db"
	"javboss/internal/jav/translation"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

// POST /jav/items/:id/description-translation translates the scraped synopsis.
// The original text is never overwritten: the result is cached next to it, and a
// cached translation is reused until the source synopsis changes.
func translateJavDescription(c *gin.Context) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id <= 0 {
		respondLocalizedError(c, http.StatusBadRequest, "影片 ID 无效", "Invalid JAV ID")
		return
	}
	var req struct {
		Force    bool   `json:"force"`
		Provider string `json:"provider"`
		Model    string `json:"model"`
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 16384)
	if err := c.ShouldBindJSON(&req); err != nil && !errors.Is(err, io.EOF) {
		respondLocalizedError(c, http.StatusBadRequest, "简介翻译请求无效", "Invalid description translation request")
		return
	}
	// Translation can outlast the default write timeout.
	if err := http.NewResponseController(c.Writer).SetWriteDeadline(time.Time{}); err != nil && !errors.Is(err, http.ErrNotSupported) {
		logging.Error("disable description translation write deadline: %v", err)
	}
	ctx := c.Request.Context()
	release, err := translation.Acquire(ctx, id)
	if err != nil {
		return
	}
	defer release()

	cfg, err := dbpkg.Default().ListConfig(ctx)
	if err != nil {
		respondLocalizedError(c, http.StatusInternalServerError, "读取翻译配置失败", "Failed to load translation settings")
		return
	}
	if !translation.DescriptionEnabled(cfg) {
		respondLocalizedError(c, http.StatusBadRequest, "简介翻译未开启", "Synopsis translation is disabled")
		return
	}
	source, cachedText, cachedModel, cachedSource, cachedAt, cachedMS, err := dbpkg.Default().GetJavDescriptionSource(ctx, id)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		respondLocalizedError(c, http.StatusNotFound, "影片不存在", "JAV item was not found")
		return
	}
	if err != nil {
		logging.Error("load jav description id=%d: %v", id, err)
		respondLocalizedError(c, http.StatusInternalServerError, "读取影片失败", "Failed to load JAV item")
		return
	}
	source = strings.TrimSpace(source)
	if source == "" {
		respondLocalizedError(c, http.StatusBadRequest, "简介为空，无需翻译", "The synopsis is empty, nothing to translate")
		return
	}
	if !req.Force && strings.TrimSpace(cachedText) != "" && cachedSource == source {
		c.JSON(http.StatusOK, gin.H{
			"zh_description":                cachedText,
			"description_translation_model": cachedModel,
			"description_translation_at":    cachedAt,
			"description_translation_ms":    cachedMS,
			"cached":                        true,
		})
		return
	}
	var translated, model string
	started := time.Now()
	provider := strings.TrimSpace(req.Provider)
	chosenModel := strings.TrimSpace(req.Model)
	if provider != "" && chosenModel != "" {
		translated, model, err = translation.TranslateDescriptionWithModel(ctx, cfg, source, provider, chosenModel)
	} else if provider != "" {
		translated, model, err = translation.TranslateDescriptionWithProvider(ctx, cfg, source, provider)
	} else {
		translated, model, err = translation.TranslateDescription(ctx, cfg, source)
	}
	if err != nil {
		logging.Error("translate jav description id=%d: %v", id, err)
		respondTitleTranslationError(c, err)
		return
	}
	elapsedMS := time.Since(started).Milliseconds()
	saved, err := dbpkg.Default().SaveJavDescriptionTranslation(ctx, id, source, translated, model, elapsedMS)
	if err != nil {
		logging.Error("save jav description translation id=%d: %v", id, err)
	}
	c.JSON(http.StatusOK, gin.H{
		"zh_description":                translated,
		"description_translation_model": model,
		"description_translation_at":    time.Now().Unix(),
		"description_translation_ms":    elapsedMS,
		"cached":                        !saved,
	})
}

// GET /jav/description-translations/pending lists titles the client may
// translate in the background (rated >= 2 stars, synopsis present, no cache).
func listPendingJavDescriptions(c *gin.Context) {
	cfg, cfgErr := dbpkg.Default().ListConfig(c.Request.Context())
	if cfgErr != nil {
		respondLocalizedError(c, http.StatusInternalServerError, "读取翻译配置失败", "Failed to load translation settings")
		return
	}
	minRating := translation.DescriptionMinRating(cfg)
	if raw := strings.TrimSpace(c.Query("min_rating")); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil {
			minRating = parsed
		}
	}
	limit, _ := strconv.Atoi(strings.TrimSpace(c.DefaultQuery("limit", "200")))
	ids, err := dbpkg.Default().ListJavPendingDescriptionIDs(c.Request.Context(), minRating, limit)
	if err != nil {
		logging.Error("list pending description translations: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "读取待翻译简介失败", "Failed to load pending synopses")
		return
	}
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, gin.H{"ids": ids})
}

// GET /jav/description-translations/missing lists rated titles without a source
// synopsis, so the client can rescrape just that field.
func listMissingJavDescriptions(c *gin.Context) {
	cfg, cfgErr := dbpkg.Default().ListConfig(c.Request.Context())
	if cfgErr != nil {
		respondLocalizedError(c, http.StatusInternalServerError, "读取翻译配置失败", "Failed to load translation settings")
		return
	}
	minRating := translation.DescriptionMinRating(cfg)
	if raw := strings.TrimSpace(c.Query("min_rating")); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil {
			minRating = parsed
		}
	}
	limit, _ := strconv.Atoi(strings.TrimSpace(c.DefaultQuery("limit", "20")))
	ids, err := dbpkg.Default().ListJavMissingDescriptionIDs(c.Request.Context(), minRating, limit)
	if err != nil {
		logging.Error("list missing descriptions: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "读取缺失简介失败", "Failed to load missing synopses")
		return
	}
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, gin.H{"ids": ids})
}
