package db

import (
	"fmt"

	"gorm.io/gorm"

	"javboss/internal/jav/scrape/metadata"
	"javboss/internal/models"
)

// resolveJavEditTagIDsTx merges explicitly selected tag IDs with names typed
// into the JAV edit dialog. Draft names are created inside the surrounding
// edit transaction, so a failed save rolls them back together with the rest
// of the change.
//
// User tags are kept distinct from scraped tags: dev's ensureJavTagsTx always
// creates scraped tags (and folds aliases / reuses existing user tags), so it
// must stay untouched. This wrapper handles the user-tag case directly and
// delegates scraped names to the existing helper.
func resolveJavEditTagIDsTx(tx *gorm.DB, selected *[]int64, names []string, provider metadata.Provider) ([]int64, error) {
	ids := make([]int64, 0, len(names))
	if selected != nil {
		ids = append(ids, (*selected)...)
	}
	if provider == metadata.ProviderUser {
		for _, name := range normalizeNames(names) {
			tag := models.JavTag{Name: name, IsUser: true}
			if err := tx.Where("name = ? AND is_user = ?", name, true).FirstOrCreate(&tag).Error; err != nil {
				return nil, fmt.Errorf("ensure user jav tag %q: %w", name, err)
			}
			ids = append(ids, tag.ID)
		}
		return ids, nil
	}
	tags, err := ensureJavTagsTx(tx, names, provider)
	if err != nil {
		return nil, err
	}
	for _, tag := range tags {
		ids = append(ids, tag.ID)
	}
	return ids, nil
}
