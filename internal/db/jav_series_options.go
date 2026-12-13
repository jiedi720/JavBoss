package db

import (
	"context"
	"fmt"
)

// ListJavSeriesOptions includes editable series even when they have no visible
// works. The regular ListJavSeries filters by linked video locations, which
// hides a series the user just typed into the edit dialog; the autocomplete
// needs the raw editable list instead.
func (store *Store) ListJavSeriesOptions(ctx context.Context, search string, limit, offset int) ([]JavSeriesSummary, int64, error) {
	if limit <= 0 {
		limit = 100
	}
	base := store.conn.WithContext(ctx).Table("jav_series js").Where("js.is_english = ?", false)
	base = applyJavSeriesSearch(base, search)
	var total int64
	if err := base.Count(&total).Error; err != nil {
		return nil, 0, fmt.Errorf("count jav series options: %w", err)
	}
	var items []JavSeriesSummary
	if err := base.Select("js.id, js.name, js.zh_name").
		Order("js.name ASC, js.id ASC").Limit(limit).Offset(max(0, offset)).
		Scan(&items).Error; err != nil {
		return nil, 0, fmt.Errorf("list jav series options: %w", err)
	}
	return items, total, nil
}
