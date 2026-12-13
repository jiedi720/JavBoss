package db

import (
	"context"
	"errors"
	"fmt"

	"javboss/internal/models"
)

// ReplaceJavSampleImages overwrites the stored stills list. The normal lookup
// path uses SetJavSampleImagesIfEmpty (fill only), but the detail modal's
// "refresh" action must be able to swap in a different set from another
// provider; a failed refresh must leave the old list untouched, which the
// caller guarantees by only calling this after a successful lookup.
func (store *Store) ReplaceJavSampleImages(ctx context.Context, javID int64, images models.JavSampleImages) (models.JavSampleImages, error) {
	if javID <= 0 {
		return nil, errors.New("jav id must be positive")
	}
	images = normalizeJavSampleImages(images)
	if len(images) == 0 {
		return models.JavSampleImages{}, nil
	}
	if err := store.conn.WithContext(ctx).Model(&models.Jav{}).
		Where("id = ?", javID).
		UpdateColumn("sample_images", images).Error; err != nil {
		return nil, fmt.Errorf("replace JAV sample images: %w", err)
	}
	var stored models.Jav
	if err := store.conn.WithContext(ctx).Select("id", "sample_images").
		Where("id = ?", javID).First(&stored).Error; err != nil {
		return nil, fmt.Errorf("load JAV sample images: %w", err)
	}
	if stored.SampleImages == nil {
		stored.SampleImages = models.JavSampleImages{}
	}
	return stored.SampleImages, nil
}
