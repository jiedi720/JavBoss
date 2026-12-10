package metadata

import (
	"context"
	"path/filepath"
	"strings"
	"time"

	"javboss/internal/common/logging"
	"javboss/internal/db"
	"javboss/internal/models"
	"javboss/internal/util"
)

// StartResolutionBackfill keeps probing videos whose media_info is still missing.
//
// The cover 4K badge is decided by the file's real resolution, so a title can only
// be marked once its file has actually been probed. Playback probes lazily, which
// leaves most never-played files unknown forever; this job fills those in the
// background a few files at a time. It reuses Load, so playback and backfill never
// probe the same video twice at once.
func StartResolutionBackfill(ctx context.Context, store *db.Store, interval time.Duration, batchSize int, gap time.Duration) {
	if store == nil {
		return
	}
	if interval <= 0 {
		interval = 5 * time.Minute
	}
	if batchSize <= 0 {
		batchSize = 40
	}
	if gap <= 0 {
		gap = 1500 * time.Millisecond
	}

	announcedIdle := false
	run := func() {
		if _, err := util.ResolveFFprobePath(); err != nil {
			logging.Error("media_info backfill: %v", err)
			return
		}
		videos, err := store.ListVideosNeedingMediaInfo(ctx, batchSize)
		if err != nil {
			logging.Error("media_info backfill: list failed: %v", err)
			return
		}
		if len(videos) == 0 {
			if !announcedIdle {
				announcedIdle = true
				logging.Info("media_info backfill: 所有在库文件都已探测过分辨率")
			}
			return
		}
		announcedIdle = false
		probed := 0
		skipped := 0
		for i := range videos {
			if ctx.Err() != nil {
				return
			}
			video := videos[i]
			path, ok := backfillVideoPath(&video)
			if !ok {
				skipped++
				continue
			}
			// 挂载点（WebDAV/云盘）卡住时不能让补扫任务一起挂死：单个文件限时探测。
			probeCtx, cancel := context.WithTimeout(ctx, 60*time.Second)
			_, err := Load(probeCtx, store, &video, path)
			cancel()
			if err != nil {
				skipped++
				continue
			}
			probed++
			select {
			case <-time.After(gap):
			case <-ctx.Done():
				return
			}
		}
		logging.Info("media_info backfill: batch=%d probed=%d skipped=%d", len(videos), probed, skipped)
	}

	go func() {
		// Give the directory scan time to settle before touching files.
		delay := time.NewTimer(45 * time.Second)
		defer delay.Stop()
		select {
		case <-ctx.Done():
			return
		case <-delay.C:
		}
		run()

		ticker := time.NewTicker(interval)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				run()
			}
		}
	}()
}

func backfillVideoPath(video *models.Video) (string, bool) {
	if video == nil || len(video.Locations) == 0 {
		return "", false
	}
	location := video.Locations[0]
	directoryPath := strings.TrimSpace(location.DirectoryRef.Path)
	relativePath := strings.TrimSpace(location.RelativePath)
	if directoryPath == "" || relativePath == "" {
		return "", false
	}
	return filepath.Join(directoryPath, filepath.FromSlash(relativePath)), true
}
