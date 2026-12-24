package db

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"regexp"
	"strings"

	"javboss/internal/models"

	"gorm.io/gorm"
)

func (store *Store) GetVideoLocationByPath(ctx context.Context, dirPath, relativePath string) (*models.VideoLocation, error) {
	var loc models.VideoLocation
	err := store.conn.WithContext(ctx).Model(&models.VideoLocation{}).
		Joins("JOIN directory ON directory.id = video_location.directory_id").
		Where("directory.path = ? AND video_location.relative_path = ?", dirPath, cleanRelativePathForDB(relativePath)).
		Where(activeDirectoryWhereSQL("directory")).First(&loc).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	return &loc, err
}

// AddWatchedTime keeps historical JAV totals independent of video locations.
// Missing rows are allowed: a video may be deleted while its player is open.
func (store *Store) AddWatchedTime(ctx context.Context, videoID, javID, deltaMS int64) error {
	_, err := store.AddWatchedTimeWithTotals(ctx, videoID, javID, deltaMS)
	return err
}

// ResetWatchedTime clears the stored watch time of one video and optionally its
// work, returning the fresh totals so the UI can update in place.
func (store *Store) ResetWatchedTime(ctx context.Context, videoID, javID int64) (WatchedTimeSnapshot, error) {
	var snapshot WatchedTimeSnapshot
	if videoID <= 0 && javID <= 0 {
		return snapshot, errors.New("nothing to reset")
	}
	err := store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if videoID > 0 {
			if err := tx.Model(&models.Video{}).Where("id = ?", videoID).
				UpdateColumn("watched_ms", 0).Error; err != nil {
				return fmt.Errorf("reset video watched time: %w", err)
			}
		}
		if videoID > 0 && javID <= 0 {
			javID = resolveVideoJavID(tx, videoID)
		}
		if javID > 0 {
			if err := tx.Model(&models.Jav{}).Where("id = ?", javID).
				UpdateColumn("watched_ms", 0).Error; err != nil {
				return fmt.Errorf("reset jav watched time: %w", err)
			}
			// The range totals are summed from jav_watch_log, so the rows have
			// to go as well; zeroing watched_ms alone left 1h43m on screen.
			if err := tx.Where("jav_id = ?", javID).
				Delete(&models.JavWatchLog{}).Error; err != nil {
				return fmt.Errorf("reset jav watch log: %w", err)
			}
			if err := tx.Where("jav_id = ?", javID).
				Delete(&models.JavWatchSession{}).Error; err != nil {
				return fmt.Errorf("reset jav watch sessions: %w", err)
			}
		}
		var err error
		snapshot, err = readWatchedTimes(tx, []int64{videoID}, []int64{javID})
		return err
	})
	if err != nil {
		return WatchedTimeSnapshot{}, err
	}
	return snapshot, nil
}

// resolveVideoJavID finds the work a video belongs to. Most video_location rows
// never got jav_id filled in, so fall back to the code in the file names —
// without it a per-video reset leaves the work's watch log behind and the range
// totals do not move.
func resolveVideoJavID(tx *gorm.DB, videoID int64) int64 {
	var linked []int64
	if err := tx.Model(&models.VideoLocation{}).
		Where("video_id = ? AND jav_id > 0", videoID).
		Limit(1).
		Pluck("jav_id", &linked).Error; err == nil && len(linked) > 0 {
		return linked[0]
	}

	var paths []string
	if err := tx.Model(&models.VideoLocation{}).
		Where("video_id = ?", videoID).
		Pluck("relative_path", &paths).Error; err != nil {
		return 0
	}
	codePattern := regexp.MustCompile(`([A-Za-z][A-Za-z0-9]*-\d+)`)
	for _, path := range paths {
		base := filepath.Base(path)
		for _, match := range codePattern.FindAllString(base, -1) {
			var ids []int64
			if err := tx.Model(&models.Jav{}).
				Where("UPPER(code) = ?", strings.ToUpper(match)).
				Limit(1).
				Pluck("id", &ids).Error; err == nil && len(ids) > 0 {
				return ids[0]
			}
		}
	}
	return 0
}

// ResolveJavIDByPath finds the work a file name refers to ("PRED-768-U.mp4" ->
// PRED-768). Used when video_location.jav_id was never filled in.
func (store *Store) ResolveJavIDByPath(ctx context.Context, relativePath string) (int64, error) {
	if strings.TrimSpace(relativePath) == "" {
		return 0, nil
	}
	codePattern := regexp.MustCompile(`([A-Za-z][A-Za-z0-9]*-\d+)`)
	for _, match := range codePattern.FindAllString(filepath.Base(relativePath), -1) {
		var ids []int64
		if err := store.conn.WithContext(ctx).Model(&models.Jav{}).
			Where("UPPER(code) = ?", strings.ToUpper(match)).
			Limit(1).
			Pluck("id", &ids).Error; err != nil {
			return 0, err
		}
		if len(ids) > 0 {
			return ids[0], nil
		}
	}
	return 0, nil
}

// LinkVideoLocationJav stores the resolved work on a location so later
// playbacks do not have to guess again.
func (store *Store) LinkVideoLocationJav(ctx context.Context, locationID, javID int64) error {
	if locationID <= 0 || javID <= 0 {
		return nil
	}
	return store.conn.WithContext(ctx).Model(&models.VideoLocation{}).
		Where("id = ? AND (jav_id IS NULL OR jav_id = 0)", locationID).
		Update("jav_id", javID).Error
}

type WatchedTimeTotal struct {
	ID        int64 `json:"id"`
	WatchedMS int64 `json:"watched_ms"`
}

type WatchedTimeSnapshot struct {
	Videos []WatchedTimeTotal `json:"videos"`
	Javs   []WatchedTimeTotal `json:"javs"`
}

// AddWatchedTimeWithTotals returns the totals from the same transaction, only
// after it commits. Callers may then notify viewers without publishing rollbacks.
func (store *Store) AddWatchedTimeWithTotals(ctx context.Context, videoID, javID, deltaMS int64) (WatchedTimeSnapshot, error) {
	var snapshot WatchedTimeSnapshot
	if videoID <= 0 || deltaMS < 0 {
		return snapshot, fmt.Errorf("invalid watched time increment")
	}
	if deltaMS == 0 {
		return snapshot, nil
	}
	err := store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Model(&models.Video{}).Where("id = ?", videoID).
			UpdateColumn("watched_ms", gorm.Expr("watched_ms + ?", deltaMS)).Error; err != nil {
			return fmt.Errorf("update video watched time: %w", err)
		}
		if javID > 0 {
			if err := tx.Model(&models.Jav{}).Where("id = ?", javID).
				UpdateColumn("watched_ms", gorm.Expr("watched_ms + ?", deltaMS)).Error; err != nil {
				return fmt.Errorf("update jav watched time: %w", err)
			}
		}
		var err error
		snapshot, err = readWatchedTimes(tx, []int64{videoID}, []int64{javID})
		return err
	})
	if err != nil {
		return WatchedTimeSnapshot{}, err
	}
	return snapshot, nil
}

// GetWatchedTimes reads just the counters, without reloading or reordering lists.
func (store *Store) GetWatchedTimes(ctx context.Context, videoIDs, javIDs []int64) (WatchedTimeSnapshot, error) {
	var snapshot WatchedTimeSnapshot
	err := store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var err error
		snapshot, err = readWatchedTimes(tx, videoIDs, javIDs)
		return err
	})
	return snapshot, err
}

func readWatchedTimes(tx *gorm.DB, videoIDs, javIDs []int64) (WatchedTimeSnapshot, error) {
	snapshot := WatchedTimeSnapshot{Videos: []WatchedTimeTotal{}, Javs: []WatchedTimeTotal{}}
	if len(videoIDs) > 0 {
		if err := tx.Model(&models.Video{}).Select("id, watched_ms").Where("id IN ?", videoIDs).Find(&snapshot.Videos).Error; err != nil {
			return snapshot, fmt.Errorf("read video watched time: %w", err)
		}
	}
	if len(javIDs) > 0 {
		if err := tx.Model(&models.Jav{}).Select("id, watched_ms").Where("id IN ?", javIDs).Find(&snapshot.Javs).Error; err != nil {
			return snapshot, fmt.Errorf("read jav watched time: %w", err)
		}
	}
	return snapshot, nil
}
