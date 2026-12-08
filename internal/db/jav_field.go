package db

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"gorm.io/gorm"

	"javboss/internal/jav/scrape/metadata"
	"javboss/internal/models"
)

// ApplyJavField writes one scraped value onto an existing record. The rescrape
// page uses it so a single row can be saved without touching the others.
//
// Scalars map to one column; tags and actors rebuild their join tables for the
// given provider only, so other sources keep their entries.
func (store *Store) ApplyJavField(ctx context.Context, javID int64, key string, value any, provider metadata.Provider) (*models.Jav, error) {
	if javID <= 0 {
		return nil, errors.New("jav id must be positive")
	}
	if provider == metadata.ProviderUnknown {
		provider = metadata.ProviderManualScrape
	}
	err := store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		// 用户锁定的字段不再接受刮削写入，必须先解锁。
		locked, err := javFieldLockedTx(tx, javID, key)
		if err != nil {
			return err
		}
		if locked {
			return fmt.Errorf("%w: %s", ErrJavFieldLocked, key)
		}
		updates := map[string]any{"updated_at": time.Now()}
		switch key {
		case "title":
			text := strings.TrimSpace(toStringValue(value))
			if text == "" {
				return errors.New("title is empty")
			}
			updates["title"] = text
			// A new title invalidates the cached Chinese translation.
			updates["zh_title"] = ""
		case "zh_title":
			updates["zh_title"] = strings.TrimSpace(toStringValue(value))
		case "description":
			updates["description"] = strings.TrimSpace(toStringValue(value))
			// A new synopsis invalidates the cached AI translation.
			updates["zh_description"] = ""
			updates["description_translation_model"] = ""
			updates["description_translation_source"] = ""
		case "release_unix":
			updates["release_unix"] = toInt64Value(value)
		case "duration_min":
			updates["duration_min"] = int(toInt64Value(value))
		case "is_uncensored":
			flag, ok := value.(bool)
			if !ok {
				return errors.New("is_uncensored must be a boolean")
			}
			updates["is_uncensored"] = flag
		case "studio":
			name := strings.TrimSpace(toStringValue(value))
			if name == "" {
				return errors.New("studio is empty")
			}
			rec, err := ensureStudioTx(tx, name)
			if err != nil {
				return err
			}
			updates["studio_id"] = rec.ID
		case "series":
			name := strings.TrimSpace(toStringValue(value))
			if name == "" {
				return errors.New("series is empty")
			}
			rec, err := ensureSeriesTx(tx, name)
			if err != nil {
				return err
			}
			updates["series_id"] = rec.ID
		case "tags":
			names, ok := toStringSlice(value)
			if !ok {
				return errors.New("tags must be a list of names")
			}
			normalized, err := normalizeScrapedJavTagNames(names)
			if err != nil {
				return err
			}
			tags, err := ensureJavTagsTx(tx, normalized, provider)
			if err != nil {
				return err
			}
			return replaceJavTagsForProviderTx(tx, javID, tags, provider)
		case "actors":
			names, ok := toStringSlice(value)
			if !ok {
				return errors.New("actors must be a list of names")
			}
			// Only the actress side is replaced: male actors keep their rows even
			// when the scraped cast list happens to contain them.
			idols, err := ensureJavIdolsTx(tx, names)
			if err != nil {
				return err
			}
			ids := make([]int64, 0, len(idols))
			for _, idol := range idols {
				if idol.Gender != models.ActorGenderFemale {
					continue
				}
				ids = append(ids, idol.ID)
			}
			return replaceJavIdolsForGenderTx(tx, javID, ids, models.ActorGenderFemale)
		case "sample_images":
			samples, ok := toSampleImages(value)
			if !ok {
				return errors.New("sample images must be a list of image objects")
			}
			updates["sample_images"] = samples
		case "male_actors":
			names, ok := toStringSlice(value)
			if !ok {
				return errors.New("male actors must be a list of names")
			}
			maleIdols, err := ensureJavMaleActorsTx(tx, names)
			if err != nil {
				return err
			}
			ids := make([]int64, 0, len(maleIdols))
			for _, idol := range maleIdols {
				ids = append(ids, idol.ID)
			}
			if err := replaceJavIdolsForGenderTx(tx, javID, ids, models.ActorGenderMale); err != nil {
				return err
			}
			return tx.Model(&models.Jav{}).Where("id = ?", javID).Update("updated_at", time.Now()).Error
		default:
			return fmt.Errorf("field %q cannot be written on its own", key)
		}
		return tx.Model(&models.Jav{}).Where("id = ?", javID).Updates(updates).Error
	})
	if err != nil {
		return nil, err
	}
	return store.GetJav(ctx, javID, nil)
}

func toStringValue(value any) string {
	if text, ok := value.(string); ok {
		return text
	}
	if value == nil {
		return ""
	}
	return fmt.Sprint(value)
}

func toStringSlice(value any) ([]string, bool) {
	switch typed := value.(type) {
	case []string:
		return typed, true
	case []any:
		out := make([]string, 0, len(typed))
		for _, item := range typed {
			text, ok := item.(string)
			if !ok {
				return nil, false
			}
			out = append(out, text)
		}
		return out, true
	default:
		return nil, false
	}
}

func toInt64Value(value any) int64 {
	switch typed := value.(type) {
	case float64:
		return int64(typed)
	case float32:
		return int64(typed)
	case int:
		return int64(typed)
	case int64:
		return typed
	case string:
		var result int64
		for _, r := range strings.TrimSpace(typed) {
			if r < '0' || r > '9' {
				return 0
			}
			result = result*10 + int64(r-'0')
		}
		return result
	default:
		return 0
	}
}

// toSampleImages accepts the shapes the rescrape UI can send: a list of
// {thumbnail_url, detail_url} objects, or a list of plain detail URLs.
func toSampleImages(value any) (models.JavSampleImages, bool) {
	list, ok := value.([]any)
	if !ok {
		if direct, ok := value.([]map[string]any); ok {
			list = make([]any, 0, len(direct))
			for _, item := range direct {
				list = append(list, item)
			}
		} else {
			return nil, false
		}
	}
	samples := make(models.JavSampleImages, 0, len(list))
	for _, item := range list {
		switch typed := item.(type) {
		case string:
			url := strings.TrimSpace(typed)
			if url == "" {
				continue
			}
			samples = append(samples, models.JavSampleImage{ThumbnailURL: url, DetailURL: url})
		case map[string]any:
			detail := strings.TrimSpace(toStringValue(typed["detail_url"]))
			thumb := strings.TrimSpace(toStringValue(typed["thumbnail_url"]))
			if detail == "" && thumb == "" {
				continue
			}
			if detail == "" {
				detail = thumb
			}
			if thumb == "" {
				thumb = detail
			}
			samples = append(samples, models.JavSampleImage{ThumbnailURL: thumb, DetailURL: detail})
		default:
			return nil, false
		}
	}
	if len(samples) == 0 {
		return nil, false
	}
	return samples, true
}
