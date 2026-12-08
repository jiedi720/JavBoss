package db

import (
	"context"
	"errors"
	"time"

	"javboss/internal/models"
)

// javScrapeSnapshotLimit is how many rescrape runs are kept per title.
const javScrapeSnapshotLimit = 10

// SaveJavScrapeSnapshot stores one rescrape result and trims older runs.
func (store *Store) SaveJavScrapeSnapshot(ctx context.Context, javID int64, code, payload string) (*models.JavScrapeSnapshot, error) {
	if javID <= 0 {
		return nil, errors.New("jav id must be positive")
	}
	rec := &models.JavScrapeSnapshot{JavID: javID, Code: code, Payload: payload, CreatedAt: time.Now()}
	if err := store.conn.WithContext(ctx).Create(rec).Error; err != nil {
		return nil, err
	}
	var keepIDs []int64
	if err := store.conn.WithContext(ctx).Model(&models.JavScrapeSnapshot{}).
		Where("jav_id = ?", javID).
		Order("created_at DESC, id DESC").
		Limit(javScrapeSnapshotLimit).
		Pluck("id", &keepIDs).Error; err != nil {
		return rec, nil
	}
	if len(keepIDs) > 0 {
		_ = store.conn.WithContext(ctx).
			Where("jav_id = ? AND id NOT IN ?", javID, keepIDs).
			Delete(&models.JavScrapeSnapshot{}).Error
	}
	return rec, nil
}

// ListJavScrapeSnapshots returns the stored runs newest first, without payloads.
func (store *Store) ListJavScrapeSnapshots(ctx context.Context, javID int64) ([]models.JavScrapeSnapshot, error) {
	var items []models.JavScrapeSnapshot
	if err := store.conn.WithContext(ctx).
		Select("id", "jav_id", "code", "created_at").
		Where("jav_id = ?", javID).
		Order("created_at DESC, id DESC").
		Limit(javScrapeSnapshotLimit).
		Find(&items).Error; err != nil {
		return nil, err
	}
	return items, nil
}

// GetJavScrapeSnapshot returns one stored run including its payload.
func (store *Store) GetJavScrapeSnapshot(ctx context.Context, id int64) (*models.JavScrapeSnapshot, error) {
	if id <= 0 {
		return nil, errors.New("snapshot id must be positive")
	}
	var rec models.JavScrapeSnapshot
	if err := store.conn.WithContext(ctx).First(&rec, id).Error; err != nil {
		return nil, err
	}
	return &rec, nil
}
