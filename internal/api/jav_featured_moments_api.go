package api

import (
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"

	"javboss/internal/common"
	"javboss/internal/common/logging"
	dbpkg "javboss/internal/db"
)

var featuredMomentNameRe = regexp.MustCompile(`^mpv_(\d{2})-(\d{2})-(\d{2})(?:\.(\d+))?\.jpg$`)

type featuredMomentRow struct {
	VideoID       int64  `gorm:"column:video_id"`
	LocationID    int64  `gorm:"column:location_id"`
	JavID         int64  `gorm:"column:jav_id"`
	Code          string `gorm:"column:code"`
	Title         string `gorm:"column:title"`
	ZhTitle       string `gorm:"column:zh_title"`
	DirectoryPath string `gorm:"column:directory_path"`
	RelativePath  string `gorm:"column:relative_path"`
}

type featuredMomentVideo struct {
	ID            int64  `json:"id"`
	LocationID    int64  `json:"location_id"`
	Filename      string `json:"filename"`
	DirectoryPath string `json:"directory_path"`
	Path          string `json:"path"`
}

type featuredMoment struct {
	VideoID        int64               `json:"video_id"`
	LocationID     int64               `json:"location_id"`
	JavID          int64               `json:"jav_id"`
	Code           string              `json:"code"`
	Title          string              `json:"title"`
	ZhTitle        string              `json:"zh_title,omitempty"`
	CoverURL       string              `json:"cover_url"`
	ScreenshotName string              `json:"screenshot_name"`
	ScreenshotURL  string              `json:"screenshot_url"`
	Second         float64             `json:"second"`
	Timestamp      string              `json:"timestamp"`
	ModifiedAt     int64               `json:"modified_at"`
	Video          featuredMomentVideo `json:"video"`
}

func parseFeaturedMomentName(name string) (float64, string, bool) {
	match := featuredMomentNameRe.FindStringSubmatch(name)
	if match == nil {
		return 0, "", false
	}
	hours, _ := strconv.Atoi(match[1])
	minutes, _ := strconv.Atoi(match[2])
	seconds, _ := strconv.Atoi(match[3])
	millis := 0.0
	if match[4] != "" {
		millis, _ = strconv.ParseFloat("0."+match[4], 64)
	}
	return float64(hours*3600+minutes*60+seconds) + millis,
		match[1] + ":" + match[2] + ":" + match[3], true
}

// handleJavFeaturedMoments lists all timestamped video screenshots across active
// JAV libraries so the "Featured" sidebar view can jump straight to each moment.
func handleJavFeaturedMoments(c *gin.Context) {
	cfg := common.CurrentConfig()
	if cfg == nil {
		respondLocalizedError(c, http.StatusInternalServerError, "应用配置尚未加载", "Application configuration is not loaded")
		return
	}

	var rows []featuredMomentRow
	err := dbpkg.Default().DB().Raw(`
		SELECT vl.video_id, vl.id AS location_id, vl.jav_id,
		       j.code, j.title, j.zh_title,
		       d.path AS directory_path, vl.relative_path
		FROM video_location vl
		JOIN video v ON v.id = vl.video_id
		JOIN jav j ON j.id = vl.jav_id
		JOIN directory d ON d.id = vl.directory_id
		WHERE d.enabled = 1 AND d.is_delete = 0 AND d.missing = 0
	`).Scan(&rows).Error
	if err != nil {
		logging.Error("list featured moments error: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "加载精选时刻失败", "Failed to load featured moments")
		return
	}

	dataDir := filepath.Dir(cfg.DatabasePath)
	items := make([]featuredMoment, 0)
	for _, row := range rows {
		screenshotDir := filepath.Join(dataDir, "video", strconv.FormatInt(row.VideoID, 10), "screenshot")
		entries, err := os.ReadDir(screenshotDir)
		if err != nil {
			continue
		}
		for _, entry := range entries {
			if entry.IsDir() {
				continue
			}
			name := entry.Name()
			second, timestamp, ok := parseFeaturedMomentName(name)
			if !ok {
				continue
			}
			info, err := entry.Info()
			if err != nil {
				continue
			}
			code := strings.TrimSpace(row.Code)
			items = append(items, featuredMoment{
				VideoID:        row.VideoID,
				LocationID:     row.LocationID,
				JavID:          row.JavID,
				Code:           code,
				Title:          row.Title,
				ZhTitle:        row.ZhTitle,
				CoverURL:       "/jav/" + code + "/cover",
				ScreenshotName: name,
				ScreenshotURL:  "/videos/" + strconv.FormatInt(row.VideoID, 10) + "/screenshots/" + name,
				Second:         second,
				Timestamp:      timestamp,
				ModifiedAt:     info.ModTime().Unix(),
				Video: featuredMomentVideo{
					ID:            row.VideoID,
					LocationID:    row.LocationID,
					Filename:      filepath.Base(row.RelativePath),
					DirectoryPath: row.DirectoryPath,
					Path:          row.RelativePath,
				},
			})
		}
	}

	sort.Slice(items, func(i, j int) bool {
		if items[i].ModifiedAt != items[j].ModifiedAt {
			return items[i].ModifiedAt > items[j].ModifiedAt
		}
		if items[i].Code != items[j].Code {
			return items[i].Code < items[j].Code
		}
		return items[i].Second < items[j].Second
	})
	if len(items) > 1000 {
		items = items[:1000]
	}
	c.JSON(http.StatusOK, gin.H{"items": items, "total": len(items)})
}
