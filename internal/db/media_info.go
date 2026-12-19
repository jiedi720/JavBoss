package db

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"javboss/internal/models"
)

// FillVideoMediaInfo fills missing/older probe data without replacing an already
// populated record or writing a stale copy of counters, subtitles or other fields.
func (store *Store) FillVideoMediaInfo(ctx context.Context, videoID int64, info models.MediaInfo) (bool, error) {
	if videoID <= 0 || !info.Complete() {
		return false, errors.New("video id and complete media info are required")
	}
	raw, err := json.Marshal(info)
	if err != nil {
		return false, fmt.Errorf("encode video media info: %w", err)
	}
	result := store.conn.WithContext(ctx).Model(&models.Video{}).
		Where("id = ? AND COALESCE(json_extract(media_info, '$.version'), 0) < ?", videoID, models.MediaInfoVersion).
		UpdateColumn("media_info", string(raw))
	if result.Error != nil {
		return false, fmt.Errorf("save video media info: %w", result.Error)
	}
	return result.RowsAffected > 0, nil
}

// FillVideoMediaInfoChapters caches chapter markers for already-probed media.
// Existing version-1 rows lack chapters_known, so playback lazily fills them
// without forcing a full media-info re-probe across the library.
func (store *Store) FillVideoMediaInfoChapters(ctx context.Context, videoID int64, info models.MediaInfo) (bool, error) {
	if videoID <= 0 || !info.Complete() || !info.ChaptersKnown {
		return false, errors.New("video id and chapter probe are required")
	}
	raw, err := json.Marshal(info)
	if err != nil {
		return false, fmt.Errorf("encode video media info chapters: %w", err)
	}
	result := store.conn.WithContext(ctx).Model(&models.Video{}).
		Where("id = ? AND COALESCE(json_extract(media_info, '$.chapters_known'), 0) = 0", videoID).
		UpdateColumn("media_info", string(raw))
	if result.Error != nil {
		return false, fmt.Errorf("save video media info chapters: %w", result.Error)
	}
	return result.RowsAffected > 0, nil
}

// ListVideosNeedingMediaInfo returns videos whose probe data is missing or written
// by an older schema, restricted to files on directories that are currently usable.
// One row per video: any reachable location is enough to probe it.
func (store *Store) ListVideosNeedingMediaInfo(ctx context.Context, limit int) ([]models.Video, error) {
	if limit <= 0 || limit > 200 {
		limit = 40
	}
	var locations []models.VideoLocation
	if err := store.conn.WithContext(ctx).
		Model(&models.VideoLocation{}).
		Joins("JOIN directory ON directory.id = video_location.directory_id").
		Joins("JOIN video ON video.id = video_location.video_id").
		Where(activeDirectoryWhereSQL("directory")).
		Where("COALESCE(directory.missing, 0) = 0").
		Where("COALESCE(json_extract(video.media_info, '$.version'), 0) < ?", models.MediaInfoVersion).
		Order("video_location.id").
		Limit(limit).
		Preload("Video").
		Preload("DirectoryRef").
		Find(&locations).Error; err != nil {
		return nil, fmt.Errorf("list videos needing media info: %w", err)
	}
	videos := make([]models.Video, 0, len(locations))
	seen := make(map[int64]struct{}, len(locations))
	for _, location := range locations {
		if location.Video.ID == 0 {
			continue
		}
		if _, ok := seen[location.Video.ID]; ok {
			continue
		}
		seen[location.Video.ID] = struct{}{}
		videos = append(videos, videoFromLocation(location))
	}
	return videos, nil
}
