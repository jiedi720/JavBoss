package api

import (
	"context"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"syscall"

	"github.com/gin-gonic/gin"

	"javboss/internal/common/logging"
	dbpkg "javboss/internal/db"
)

type videoFileEntry struct {
	VideoID     int64  `json:"video_id"`
	Size        int64  `json:"size"`
	DurationSec int64  `json:"duration_sec"`
	Path        string `json:"path"`
	LocationID  int64  `json:"location_id"`
	DirectoryID int64  `json:"directory_id"`
	Missing     bool   `json:"missing"`
	// Hardlink marks a file that shares its inode with another copy of the same
	// work: deleting one path does not free the space until the last one goes.
	Hardlink bool `json:"hardlink"`
}

type videoDuplicateGroup struct {
	JavID        int64            `json:"jav_id"`
	Code         string           `json:"code"`
	Files        []videoFileEntry `json:"files"`
	NearSame     bool             `json:"near_same"`
	SameDuration bool             `json:"same_duration"`
	// Hardlink is set when the group's files are hard links of each other.
	Hardlink bool `json:"hardlink"`
}

// fileKey identifies one physical file on disk: rows that point at the same
// file (a directory registered twice, or the WebDAV mount of our own NAS)
// share this key and are reported once.
// fileKey identifies one physical file on disk (used for diagnostics).
func fileKey(path string) string {
	info, err := os.Stat(path)
	if err != nil {
		return "missing:" + path
	}
	if stat, ok := info.Sys().(*syscall.Stat_t); ok {
		return fmt.Sprintf("%d:%d", stat.Dev, stat.Ino)
	}
	return fmt.Sprintf("%d:%d", info.Size(), info.ModTime().Unix())
}

// inodeKey returns dev:ino for a real file, or "" when the platform has no
// inode information. Two paths with the same inode are hard links: different
// names, one copy of the data.
func inodeKey(path string) string {
	info, err := os.Stat(path)
	if err != nil {
		return ""
	}
	if stat, ok := info.Sys().(*syscall.Stat_t); ok {
		return fmt.Sprintf("%d:%d", stat.Dev, stat.Ino)
	}
	return ""
}

// aliasPath maps a path inside the WebDAV self-mount onto the local library
// path of the same file, so it is not reported as a second copy.
func aliasPath(directoryPath, relativePath string, directories []string) string {
	if !strings.Contains(directoryPath, "@remote/webdav") {
		return ""
	}
	for _, candidate := range directories {
		if strings.Contains(candidate, "@remote/webdav") || candidate == directoryPath {
			continue
		}
		full := filepath.Join(candidate, relativePath)
		if _, err := os.Stat(full); err == nil {
			return full
		}
	}
	return ""
}

// listJavVideoDuplicates lists works whose rows point at more than one real
// file on disk. Several rows for the same file are merged into one entry.
func listJavVideoDuplicates(c *gin.Context) {
	groups, stale, err := collectDuplicateGroups(c.Request.Context())
	if err != nil {
		logging.Error("list jav video files: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "读取视频文件失败", "Failed to load video files")
		return
	}
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, gin.H{"groups": groups, "stale": stale})
}

// collectDuplicateGroups resolves every library row to a real file and groups
// the works that still have more than one file on disk.
func collectDuplicateGroups(ctx context.Context) ([]*videoDuplicateGroup, int, error) {
	rows, err := dbpkg.Default().ListJavVideoFiles(ctx)
	if err != nil {
		return nil, 0, err
	}

	directories := make([]string, 0, 16)
	seenDir := map[string]bool{}
	for _, row := range rows {
		if !seenDir[row.DirectoryPath] {
			seenDir[row.DirectoryPath] = true
			directories = append(directories, row.DirectoryPath)
		}
	}

	stale := 0
	codes := map[int64]string{}
	byJav := map[int64]map[string]videoFileEntry{}

	inodeUse := map[int64]map[string]int{}
	for _, row := range rows {
		full := filepath.Join(row.DirectoryPath, row.RelativePath)
		resolved := full
		if _, statErr := os.Stat(full); statErr != nil {
			if alias := aliasPath(row.DirectoryPath, row.RelativePath, directories); alias != "" {
				resolved = alias
			}
		}
		// A row whose file is gone from disk is not a second copy: it is a
		// leftover from an old scan. Only real files are compared.
		if _, statErr := os.Stat(resolved); statErr != nil {
			stale++
			continue
		}
		// Hard links are real duplicates from the user's point of view (two
		// paths for one work), so bucket by path and remember the inode to
		// tell them apart from an ordinary second copy.
		if inode := inodeKey(resolved); inode != "" {
			if inodeUse[row.JavID] == nil {
				inodeUse[row.JavID] = map[string]int{}
			}
			inodeUse[row.JavID][inode]++
		}
		key := resolved

		if codes[row.JavID] == "" {
			codes[row.JavID] = row.Code
		}
		bucket := byJav[row.JavID]
		if bucket == nil {
			bucket = map[string]videoFileEntry{}
			byJav[row.JavID] = bucket
		}
		display := strings.Replace(resolved, "/host", "", 1)
		if existing, ok := bucket[key]; ok {
			// Same file: prefer the plain local path over the WebDAV mount.
			if strings.Contains(existing.Path, "@remote/webdav") && !strings.Contains(display, "@remote/webdav") {
				existing.Path = display
				existing.LocationID = row.LocationID
				existing.DirectoryID = row.DirectoryID
				bucket[key] = existing
			}
			continue
		}
		bucket[key] = videoFileEntry{
			VideoID:     row.VideoID,
			Size:        row.Size,
			DurationSec: row.DurationSec,
			Path:        display,
			LocationID:  row.LocationID,
			DirectoryID: row.DirectoryID,
			Missing:     strings.HasPrefix(key, "missing:"),
		}
	}

	groups := make([]*videoDuplicateGroup, 0, len(byJav))
	for javID, bucket := range byJav {
		if len(bucket) < 2 {
			continue
		}
		group := &videoDuplicateGroup{JavID: javID, Code: codes[javID]}
		for _, used := range inodeUse[javID] {
			if used > 1 {
				group.Hardlink = true
				break
			}
		}
		for _, file := range bucket {
			group.Files = append(group.Files, file)
		}
		sort.Slice(group.Files, func(i, j int) bool { return group.Files[i].Size > group.Files[j].Size })
		if group.Hardlink {
			for i := range group.Files {
				group.Files[i].Hardlink = true
			}
		}
		for i := 0; i < len(group.Files); i++ {
			for j := i + 1; j < len(group.Files); j++ {
				a, b := group.Files[i], group.Files[j]
				if a.Size > 0 && b.Size > 0 {
					largest := a.Size
					if b.Size > largest {
						largest = b.Size
					}
					if float64(largest-a.Size)/float64(largest) < 0.002 &&
						float64(largest-b.Size)/float64(largest) < 0.002 {
						group.NearSame = true
					}
				}
				if a.DurationSec > 2 && b.DurationSec > 2 {
					diff := a.DurationSec - b.DurationSec
					if diff < 0 {
						diff = -diff
					}
					if diff <= 2 {
						group.SameDuration = true
					}
				}
			}
		}
		groups = append(groups, group)
	}
	sort.Slice(groups, func(i, j int) bool { return groups[i].Code < groups[j].Code })
	return groups, stale, nil
}

type tagDuplicatesRequest struct {
	Name string `json:"name"`
}

// tagDuplicateWorks puts a user tag (default 重复) on every work that still has
// several files on disk.
func tagDuplicateWorks(c *gin.Context) {
	var req tagDuplicatesRequest
	_ = c.ShouldBindJSON(&req)
	name := strings.TrimSpace(req.Name)
	if name == "" {
		name = "重复"
	}
	ctx := c.Request.Context()
	groups, _, err := collectDuplicateGroups(ctx)
	if err != nil {
		logging.Error("collect duplicates: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "读取视频文件失败", "Failed to load video files")
		return
	}
	ids := make([]int64, 0, len(groups))
	for _, group := range groups {
		ids = append(ids, group.JavID)
	}
	if len(ids) == 0 {
		c.JSON(http.StatusOK, gin.H{"tag_id": 0, "tag_name": name, "tagged": 0})
		return
	}
	tag, err := dbpkg.Default().CreateJavTag(ctx, name)
	if err != nil {
		logging.Error("create jav tag %q: %v", name, err)
		respondLocalizedError(c, http.StatusInternalServerError, "创建标签失败", "Failed to create the tag")
		return
	}
	if err := dbpkg.Default().AddJavTagToJavs(ctx, tag.ID, ids); err != nil {
		logging.Error("tag duplicate works: %v", err)
		respondLocalizedError(c, http.StatusInternalServerError, "添加标签失败", "Failed to add the tag")
		return
	}
	c.JSON(http.StatusOK, gin.H{"tag_id": tag.ID, "tag_name": tag.Name, "tagged": len(ids)})
}

type deleteJavVideoRequest struct {
	VideoID    int64 `json:"video_id"`
	LocationID int64 `json:"location_id"`
	DeleteFile bool  `json:"delete_file"`
}

// deleteJavVideo removes one video from the library, optionally deleting the
// file on disk as well.
func deleteJavVideo(c *gin.Context) {
	var req deleteJavVideoRequest
	if err := c.ShouldBindJSON(&req); err != nil || req.VideoID <= 0 {
		respondLocalizedError(c, http.StatusBadRequest, "请求无效", "Invalid request")
		return
	}
	ctx := c.Request.Context()
	rows, err := dbpkg.Default().ListJavVideoFiles(ctx)
	if err != nil {
		respondLocalizedError(c, http.StatusInternalServerError, "读取视频文件失败", "Failed to load video files")
		return
	}
	removed := 0
	// A hard-linked copy shares the video row with its sibling, so deleting by
	// video id would drop both paths. Pin the delete to one location when the
	// caller names it.
	locationScoped := req.LocationID > 0
	for _, row := range rows {
		if row.VideoID != req.VideoID || !req.DeleteFile {
			continue
		}
		if locationScoped && row.LocationID != req.LocationID {
			continue
		}
		full := filepath.Join(row.DirectoryPath, row.RelativePath)
		if err := os.Remove(full); err != nil && !os.IsNotExist(err) {
			logging.Error("delete jav video file %s: %v", full, err)
			respondLocalizedError(c, http.StatusBadGateway, "删除文件失败："+err.Error(), "Failed to delete the file: "+err.Error())
			return
		}
		removed++
	}
	if locationScoped {
		remaining, err := dbpkg.Default().DeleteJavVideoLocation(ctx, req.LocationID)
		if err != nil {
			logging.Error("delete jav video location id=%d: %v", req.LocationID, err)
			respondLocalizedError(c, http.StatusInternalServerError, "删除记录失败", "Failed to delete the record")
			return
		}
		if remaining == 0 {
			if err := dbpkg.Default().DeleteJavVideo(ctx, req.VideoID); err != nil {
				logging.Error("delete jav video id=%d: %v", req.VideoID, err)
				respondLocalizedError(c, http.StatusInternalServerError, "删除记录失败", "Failed to delete the record")
				return
			}
		}
		c.JSON(http.StatusOK, gin.H{"ok": true, "files_removed": removed})
		return
	}
	if err := dbpkg.Default().DeleteJavVideo(ctx, req.VideoID); err != nil {
		logging.Error("delete jav video id=%d: %v", req.VideoID, err)
		respondLocalizedError(c, http.StatusInternalServerError, "删除记录失败", "Failed to delete the record")
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true, "files_removed": removed})
}
