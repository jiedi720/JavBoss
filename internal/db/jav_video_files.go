package db

import (
	"context"

	"gorm.io/gorm"

	"javboss/internal/models"
)

// JavVideoFile is one file of a work, together with the directory it lives in.
type JavVideoFile struct {
	JavID         int64
	Code          string
	VideoID       int64
	Size          int64
	DurationSec   int64
	LocationID    int64
	DirectoryID   int64
	DirectoryPath string
	RelativePath  string
}

// ListJavVideoFiles returns every linked video file. The caller groups the rows
// by work to find titles with more than one file.
func (store *Store) ListJavVideoFiles(ctx context.Context) ([]JavVideoFile, error) {
	var rows []JavVideoFile
	err := store.conn.WithContext(ctx).
		Table("video_location l").
		Select(`l.jav_id AS jav_id, j.code AS code, l.video_id AS video_id, v.size AS size, v.duration_sec AS duration_sec,
			l.id AS location_id, l.directory_id AS directory_id, d.path AS directory_path,
			l.relative_path AS relative_path`).
		Joins("JOIN jav j ON j.id = l.jav_id").
		Joins("JOIN video v ON v.id = l.video_id").
		Joins("JOIN directory d ON d.id = l.directory_id").
		Where("l.jav_id IS NOT NULL AND d.enabled = ?", true).
		Order("l.jav_id ASC, v.size DESC").
		Scan(&rows).Error
	return rows, err
}

// DeleteJavVideoLocation removes a single location row and reports how many
// locations still point at the same video (0 means the video row is orphaned).
func (store *Store) DeleteJavVideoLocation(ctx context.Context, locationID int64) (int64, error) {
	var remaining int64
	err := store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var row models.VideoLocation
		if err := tx.Where("id = ?", locationID).Take(&row).Error; err != nil {
			return err
		}
		if err := tx.Where("id = ?", locationID).Delete(&models.VideoLocation{}).Error; err != nil {
			return err
		}
		return tx.Model(&models.VideoLocation{}).Where("video_id = ?", row.VideoID).Count(&remaining).Error
	})
	return remaining, err
}

// DeleteJavVideo removes one video and every location row pointing at it.
func (store *Store) DeleteJavVideo(ctx context.Context, videoID int64) error {
	return store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("video_id = ?", videoID).Delete(&models.VideoLocation{}).Error; err != nil {
			return err
		}
		return tx.Where("id = ?", videoID).Delete(&models.Video{}).Error
	})
}
