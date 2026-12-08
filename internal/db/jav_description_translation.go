package db

import (
	"context"
	"fmt"
	"time"

	"javboss/internal/models"
)

// SaveJavDescriptionTranslation stores the AI translation without touching the
// scraped description. The UPDATE is guarded by the source text so a rescrape
// that changes the synopsis in flight leaves the stale translation unused.
func (store *Store) SaveJavDescriptionTranslation(ctx context.Context, javID int64, source, translated, model string, elapsedMS int64) (bool, error) {
	if javID <= 0 {
		return false, fmt.Errorf("save jav description translation: invalid id %d", javID)
	}
	result := store.conn.WithContext(ctx).
		Model(&models.Jav{}).
		Where("id = ? AND description = ?", javID, source).
		Updates(map[string]any{
			"zh_description":                 translated,
			"description_translation_model":  model,
			"description_translation_source": source,
			"description_translation_at":     time.Now().Unix(),
			"description_translation_ms":     elapsedMS,
		})
	if result.Error != nil {
		return false, fmt.Errorf("save jav description translation: %w", result.Error)
	}
	return result.RowsAffected > 0, nil
}

// GetJavDescriptionSource returns just the fields the description translator
// needs, keeping the call cheap when the detail page asks for it.
func (store *Store) GetJavDescriptionSource(ctx context.Context, javID int64) (description, translated, model, source string, translatedAt, elapsedMS int64, err error) {
	var row struct {
		Description   string
		ZhDescription string
		Model         string
		Source        string
		TranslatedAt  int64
		ElapsedMS     int64
	}
	err = store.conn.WithContext(ctx).
		Model(&models.Jav{}).
		Select("description, zh_description, description_translation_model AS model, description_translation_source AS source, description_translation_at AS translated_at, description_translation_ms AS elapsed_ms").
		Where("id = ?", javID).
		Take(&row).Error
	if err != nil {
		return "", "", "", "", 0, 0, err
	}
	return row.Description, row.ZhDescription, row.Model, row.Source, row.TranslatedAt, row.ElapsedMS, nil
}

// ActorGendersByNames maps existing actor names to their stored gender, so the
// rescrape preview can split a mixed cast list into actresses and male actors.
func (store *Store) ActorGendersByNames(ctx context.Context, names []string) map[string]string {
	result := make(map[string]string, len(names))
	if len(names) == 0 {
		return result
	}
	var rows []struct {
		Name   string
		Gender string
	}
	if err := store.conn.WithContext(ctx).
		Model(&models.JavIdol{}).
		Select("name, gender").
		Where("name IN ?", names).
		Scan(&rows).Error; err != nil {
		return result
	}
	for _, row := range rows {
		result[row.Name] = row.Gender
	}
	return result
}

// ListJavPendingDescriptionIDs returns titles that deserve an automatic
// synopsis translation: rated 2 stars or more, with a source synopsis and no
// cached Chinese text yet.
func (store *Store) ListJavPendingDescriptionIDs(ctx context.Context, minRating int, limit int) ([]int64, error) {
	if minRating <= 0 {
		minRating = 2
	}
	if limit <= 0 || limit > 500 {
		limit = 200
	}
	ids := make([]int64, 0, limit)
	err := store.conn.WithContext(ctx).
		Model(&models.Jav{}).
		Where("favorite_rating >= ?", minRating).
		Where("TRIM(COALESCE(description, '')) <> '' AND TRIM(COALESCE(zh_description, '')) = ''").
		Order("favorite_rating DESC, updated_at DESC").
		Limit(limit).
		Pluck("id", &ids).Error
	return ids, err
}

// ListJavMissingDescriptionIDs returns rated titles whose source synopsis is
// still empty, so the backfill job can scrape it.
func (store *Store) ListJavMissingDescriptionIDs(ctx context.Context, minRating int, limit int) ([]int64, error) {
	if minRating <= 0 {
		minRating = 2
	}
	if limit <= 0 || limit > 200 {
		limit = 20
	}
	ids := make([]int64, 0, limit)
	err := store.conn.WithContext(ctx).
		Model(&models.Jav{}).
		Where("favorite_rating >= ?", minRating).
		Where("TRIM(COALESCE(description, '')) = ''").
		Order("favorite_rating DESC, updated_at DESC").
		Limit(limit).
		Pluck("id", &ids).Error
	return ids, err
}
