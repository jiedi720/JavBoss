package db

import (
	"context"
	"fmt"

	"javboss/internal/models"
)

// ConfirmJavNoSeriesIfMissing records that all accepted providers agreed this
// work has no series, guarded against concurrent edits.
func (store *Store) ConfirmJavNoSeriesIfMissing(ctx context.Context, item JavEnrichmentItem) (bool, error) {
	result := store.conn.WithContext(ctx).Model(&models.Jav{}).
		Where("id = ? AND code = ? AND release_unix = ?", item.ID, item.Code, item.ReleaseUnix).
		Where("series_id IS NULL AND no_series = ?", false).
		Where("is_uncensored IS NULL OR is_uncensored = ?", false).
		Update("no_series", true)
	if result.Error != nil {
		return false, fmt.Errorf("confirm jav has no series: %w", result.Error)
	}
	return result.RowsAffected > 0, nil
}
