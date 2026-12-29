package api

import (
	"compress/gzip"
	"encoding/json"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"

	"javboss/internal/common/logging"
	dbpkg "javboss/internal/db"
	"javboss/internal/models"
)

type compactJavEditOption struct {
	ID          int64    `json:"id"`
	Gender      string   `json:"gender,omitempty"`
	Name        string   `json:"name"`
	RomanName   string   `json:"roman_name,omitempty"`
	ChineseName string   `json:"chinese_name,omitempty"`
	ZhName      string   `json:"zh_name,omitempty"`
	WorkCount   int64    `json:"work_count,omitempty"`
	Aliases     []string `json:"aliases,omitempty"`
}

type compactJavEditOptions struct {
	Actors  []compactJavEditOption `json:"actors"`
	Idols   []compactJavEditOption `json:"idols"`
	Studios []compactJavEditOption `json:"studios"`
	Series  []compactJavEditOption `json:"series"`
}

// getJavEditOptions serves all four JAV editor option lists in one compact,
// gzip-compressed response, replacing six paginated ~1MB requests.
func getJavEditOptions(c *gin.Context) {
	ctx := c.Request.Context()
	const limit = 10000
	store := dbpkg.Default()
	actors, _, err := store.ListJavIdolOptions(ctx, "", limit, 0, nil, models.ActorGenderMale)
	if err != nil {
		logging.Error("list compact actor options: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "加载男优选项失败", "Failed to load actor options")
		return
	}
	idols, _, err := store.ListJavIdolOptions(ctx, "", limit, 0, nil, models.ActorGenderFemale)
	if err != nil {
		logging.Error("list compact idol options: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "加载女优选项失败", "Failed to load idol options")
		return
	}
	studios, _, err := store.ListJavStudioOptions(ctx, "", limit, 0)
	if err != nil {
		logging.Error("list compact studio options: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "加载片商选项失败", "Failed to load studio options")
		return
	}
	series, _, err := store.ListJavSeriesOptions(ctx, "", limit, 0)
	if err != nil {
		logging.Error("list compact series options: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "加载系列选项失败", "Failed to load series options")
		return
	}

	result := compactJavEditOptions{
		Actors:  make([]compactJavEditOption, 0, len(actors)),
		Idols:   make([]compactJavEditOption, 0, len(idols)),
		Studios: make([]compactJavEditOption, 0, len(studios)),
		Series:  make([]compactJavEditOption, 0, len(series)),
	}
	for _, a := range actors {
		result.Actors = append(result.Actors, compactOptionFromIdol(a))
	}
	for _, a := range idols {
		result.Idols = append(result.Idols, compactOptionFromIdol(a))
	}
	for _, s := range studios {
		result.Studios = append(result.Studios, compactJavEditOption{
			ID: s.ID, Name: s.Name, Aliases: s.Aliases,
		})
	}
	for _, s := range series {
		result.Series = append(result.Series, compactJavEditOption{
			ID: s.ID, Name: s.Name, ZhName: s.ZhName,
		})
	}
	payload, err := json.Marshal(result)
	if err != nil {
		respondLocalizedError(c, http.StatusInternalServerError, "生成选项失败", "Failed to encode options")
		return
	}
	c.Header("Cache-Control", "no-store")
	if strings.Contains(strings.ToLower(c.GetHeader("Accept-Encoding")), "gzip") {
		c.Header("Content-Encoding", "gzip")
		c.Header("Vary", "Accept-Encoding")
		gz := gzip.NewWriter(c.Writer)
		defer func() { _ = gz.Close() }()
		_, _ = gz.Write(payload)
		return
	}
	c.Data(http.StatusOK, "application/json; charset=utf-8", payload)
}

func compactOptionFromIdol(a dbpkg.JavIdolSummary) compactJavEditOption {
	return compactJavEditOption{
		ID:          a.ID,
		Gender:      a.Gender,
		Name:        a.Name,
		RomanName:   a.RomanName,
		ChineseName: a.ChineseName,
		WorkCount:   a.WorkCount,
		Aliases:     a.Aliases,
	}
}
