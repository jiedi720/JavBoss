package db

import (
	"context"
	"time"

	"gorm.io/gorm"

	"javboss/internal/models"
)

// SetJavTagFavorite marks or unmarks a JAV tag (jav_tag table) as favorite.
func (store *Store) SetJavTagFavorite(ctx context.Context, tagID int64, isFavorite bool) error {
	if tagID <= 0 {
		return gorm.ErrRecordNotFound
	}
	res := store.conn.WithContext(ctx).
		Model(&models.JavTag{}).
		Where("id = ?", tagID).
		Updates(map[string]any{
			"is_favorite": isFavorite,
			"updated_at":  time.Now(),
		})
	if res.Error != nil {
		return res.Error
	}
	if res.RowsAffected == 0 {
		return gorm.ErrRecordNotFound
	}
	return nil
}
