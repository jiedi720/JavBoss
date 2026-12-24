package db

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"javboss/internal/models"
	"javboss/internal/util"

	"gorm.io/gorm"
)

// JavTagAliasKey folds one spelling to the key used for alias lookups:
// traditional/simplified Chinese collapse, 単→單 folds, spaces/punctuation and
// case are dropped. Unlike scraper tag normalization, manual aliases are not
// dropped for containing words like 無碼 — explicit aliases must never vanish silently.
func JavTagAliasKey(name string) (string, bool) {
	name = strings.TrimSpace(name)
	if name == "" {
		return "", false
	}
	traditional, err := util.TraditionalizeChineseName(name)
	if err != nil || strings.TrimSpace(traditional) == "" {
		traditional = name
	}
	cleaned := strings.NewReplacer("　", " ", "単", "單").Replace(traditional)
	cleaned = strings.ReplaceAll(cleaned, "無碼", "無修正")
	cleaned = strings.TrimSpace(cleaned)
	key := strings.ToLower(strings.Join(strings.Fields(cleaned), ""))
	key = strings.NewReplacer("・", "", "·", "", "･", "", " ", "", "	", "", "-", "", "_", "", "/", "", "／", "", "、", "", ",", "", "，", "").Replace(key)
	if key == "" {
		return "", false
	}
	return key, true
}

// resolveJavTagAliasTx is the package-level form used inside tag-writing
// transactions (scrape path).
func resolveJavTagAliasTx(tx *gorm.DB, name string) (*models.JavTag, bool, error) {
	return (&Store{conn: tx}).findJavTagByAliasTx(tx, name)
}

func (store *Store) findJavTagByAliasTx(tx *gorm.DB, name string) (*models.JavTag, bool, error) {
	key, ok := JavTagAliasKey(name)
	if !ok {
		return nil, false, nil
	}
	var alias models.JavTagAlias
	err := tx.Where("alias_norm = ?", key).First(&alias).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, false, nil
	}
	if err != nil {
		return nil, false, fmt.Errorf("find jav tag alias %q: %w", name, err)
	}
	var tag models.JavTag
	if err := tx.First(&tag, alias.CanonicalTagID).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			// Alias points at a tag that no longer exists: drop the stale row.
			if delErr := tx.Delete(&models.JavTagAlias{}, alias.ID).Error; delErr != nil {
				return nil, false, fmt.Errorf("delete stale jav tag alias %q: %w", name, delErr)
			}
			return nil, false, nil
		}
		return nil, false, fmt.Errorf("load aliased jav tag %d: %w", alias.CanonicalTagID, err)
	}
	return &tag, true, nil
}

// ResolveJavTagAlias returns the canonical tag for a spelling, if one is defined.
func (store *Store) ResolveJavTagAlias(ctx context.Context, name string) (*models.JavTag, bool, error) {
	return store.findJavTagByAliasTx(store.conn.WithContext(ctx), name)
}

// ListJavTagAliases returns the spellings registered for one canonical tag.
func (store *Store) ListJavTagAliases(ctx context.Context, tagID int64) ([]models.JavTagAlias, error) {
	rows := []models.JavTagAlias{}
	q := store.conn.WithContext(ctx).Order("alias ASC")
	if tagID > 0 {
		q = q.Where("canonical_tag_id = ?", tagID)
	}
	if err := q.Find(&rows).Error; err != nil {
		return nil, fmt.Errorf("list jav tag aliases: %w", err)
	}
	return rows, nil
}

// AddJavTagAliases registers extra spellings for an existing tag, so a later
// scrape writing 「パンティストッキング」 lands on 「パンスト」 instead of
// creating a second tag.
type JavTagAliasAddResult struct {
	Added      int      `json:"added"`
	Duplicate  []string `json:"duplicate"`
	SelfName   []string `json:"self_name"`
	Invalid    []string `json:"invalid"`
	Retargeted []string `json:"retargeted"`
}

func (store *Store) AddJavTagAliases(ctx context.Context, tagID int64, names []string) (*JavTagAliasAddResult, error) {
	result := &JavTagAliasAddResult{}
	if tagID <= 0 {
		return nil, errors.New("tag id is required")
	}
	var tag models.JavTag
	if err := store.conn.WithContext(ctx).First(&tag, tagID).Error; err != nil {
		return nil, fmt.Errorf("jav tag %d not found: %w", tagID, err)
	}
	canonicalKey, _ := JavTagAliasKey(tag.Name)
	err := store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		seen := map[string]struct{}{}
		for _, raw := range names {
			name := strings.TrimSpace(raw)
			key, ok := JavTagAliasKey(name)
			if !ok {
				if name != "" {
					result.Invalid = append(result.Invalid, name)
				}
				continue
			}
			if key == canonicalKey {
				result.SelfName = append(result.SelfName, name)
				continue
			}
			if _, dup := seen[key]; dup {
				result.Duplicate = append(result.Duplicate, name)
				continue
			}
			seen[key] = struct{}{}
			var existing models.JavTagAlias
			err := tx.Where("alias_norm = ?", key).First(&existing).Error
			switch {
			case errors.Is(err, gorm.ErrRecordNotFound):
				if createErr := tx.Create(&models.JavTagAlias{Alias: name, AliasNorm: key, CanonicalTagID: tagID}).Error; createErr != nil {
					return fmt.Errorf("create jav tag alias %q: %w", name, createErr)
				}
				result.Added++
			case err != nil:
				return fmt.Errorf("find jav tag alias %q: %w", name, err)
			case existing.CanonicalTagID != tagID:
				if upErr := tx.Model(&models.JavTagAlias{}).Where("id = ?", existing.ID).Updates(map[string]any{"canonical_tag_id": tagID, "alias": name}).Error; upErr != nil {
					return fmt.Errorf("retarget jav tag alias %q: %w", name, upErr)
				}
				result.Added++
				result.Retargeted = append(result.Retargeted, name)
			default:
				result.Duplicate = append(result.Duplicate, name)
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return result, nil
}

// DeleteJavTagAlias removes one alias row.
func (store *Store) DeleteJavTagAlias(ctx context.Context, aliasID int64) error {
	if aliasID <= 0 {
		return errors.New("alias id is required")
	}
	if err := store.conn.WithContext(ctx).Delete(&models.JavTagAlias{}, aliasID).Error; err != nil {
		return fmt.Errorf("delete jav tag alias: %w", err)
	}
	return nil
}

type javTagMergeSource struct {
	ID         int64  `json:"id"`
	Name       string `json:"name"`
	IsUser     bool   `json:"is_user"`
	CategoryID *int64 `json:"category_id,omitempty"`
	SortOrder  int    `json:"sort_order"`
}

type javTagMergeMove struct {
	SourceID int64 `json:"source_id"`
	JavID    int64 `json:"jav_id"`
	Provider int   `json:"provider"`
}

type javTagMergePayload struct {
	Sources  []javTagMergeSource `json:"sources"`
	Moved    []javTagMergeMove   `json:"moved"`
	Inserted []javTagMergeMove   `json:"inserted"`
	Aliases  []string            `json:"aliases"`
}

// MergeJavTags folds every source tag into target: mappings move over, each
// source spelling (and any alias already pointing at it) becomes an alias of the
// target, then the source tags are deleted. The whole thing is snapshotted so
// it can be undone.
func (store *Store) MergeJavTags(ctx context.Context, sourceIDs []int64, targetID int64) (*models.JavTagMergeLog, error) {
	if targetID <= 0 {
		return nil, errors.New("target tag id is required")
	}
	clean := make([]int64, 0, len(sourceIDs))
	seen := map[int64]struct{}{}
	for _, id := range sourceIDs {
		if id <= 0 || id == targetID {
			continue
		}
		if _, dup := seen[id]; dup {
			continue
		}
		seen[id] = struct{}{}
		clean = append(clean, id)
	}
	if len(clean) == 0 {
		return nil, errors.New("at least one source tag is required")
	}

	var log models.JavTagMergeLog
	err := store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var target models.JavTag
		if err := tx.First(&target, targetID).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return fmt.Errorf("target tag %d not found", targetID)
			}
			return fmt.Errorf("load target tag: %w", err)
		}

		payload := javTagMergePayload{}
		aliasNames := map[string]string{}
		if targetKey, ok := JavTagAliasKey(target.Name); ok {
			aliasNames[targetKey] = target.Name
		}
		names := make([]string, 0, len(clean))

		for _, sourceID := range clean {
			var source models.JavTag
			if err := tx.First(&source, sourceID).Error; err != nil {
				if errors.Is(err, gorm.ErrRecordNotFound) {
					continue
				}
				return fmt.Errorf("load source tag %d: %w", sourceID, err)
			}
			payload.Sources = append(payload.Sources, javTagMergeSource{
				ID: source.ID, Name: source.Name, IsUser: source.IsUser,
				CategoryID: source.CategoryID, SortOrder: source.SortOrder,
			})
			if key, ok := JavTagAliasKey(source.Name); ok {
				if _, exists := aliasNames[key]; !exists {
					aliasNames[key] = source.Name
				}
			}
			names = append(names, source.Name)

			// Any spelling that already points at the source follows the merge.
			var aliases []models.JavTagAlias
			if err := tx.Where("canonical_tag_id = ?", source.ID).Find(&aliases).Error; err != nil {
				return fmt.Errorf("load aliases of %q: %w", source.Name, err)
			}
			for _, alias := range aliases {
				if _, exists := aliasNames[alias.AliasNorm]; !exists {
					aliasNames[alias.AliasNorm] = alias.Alias
				}
			}

			var maps []models.JavTagMap
			if err := tx.Where("jav_tag_id = ?", source.ID).Find(&maps).Error; err != nil {
				return fmt.Errorf("load mappings of %q: %w", source.Name, err)
			}
			for _, row := range maps {
				var dup int64
				if err := tx.Model(&models.JavTagMap{}).
					Where("jav_tag_id = ? AND jav_id = ? AND provider = ?", targetID, row.JavID, row.Provider).
					Count(&dup).Error; err != nil {
					return fmt.Errorf("check existing mapping: %w", err)
				}
				if dup == 0 {
					if err := tx.Create(&models.JavTagMap{JavID: row.JavID, JavTagID: targetID, Provider: row.Provider, CreatedAt: row.CreatedAt}).Error; err != nil {
						return fmt.Errorf("move mapping to target: %w", err)
					}
					payload.Inserted = append(payload.Inserted, javTagMergeMove{JavID: row.JavID, Provider: row.Provider})
				}
				payload.Moved = append(payload.Moved, javTagMergeMove{SourceID: source.ID, JavID: row.JavID, Provider: row.Provider})
			}
			if err := tx.Where("jav_tag_id = ?", source.ID).Delete(&models.JavTagMap{}).Error; err != nil {
				return fmt.Errorf("delete source mappings: %w", err)
			}
			if err := tx.Where("canonical_tag_id = ?", source.ID).Model(&models.JavTagAlias{}).
				Update("canonical_tag_id", targetID).Error; err != nil {
				return fmt.Errorf("retarget aliases of %q: %w", source.Name, err)
			}
			if err := tx.Delete(&models.JavTag{}, source.ID).Error; err != nil {
				return fmt.Errorf("delete source tag %q: %w", source.Name, err)
			}
		}

		if len(payload.Sources) == 0 {
			return errors.New("no source tags were merged")
		}

		// 合并是人为整理过的结果：目标标签升级成自定义标签，
		// 免得同一批合并出来的标签一半绿色（自定义）一半橙色（刮削）。
		if !target.IsUser {
			if err := tx.Model(&models.JavTag{}).Where("id = ?", targetID).Update("is_user", true).Error; err != nil {
				return fmt.Errorf("promote merged tag to user tag: %w", err)
			}
		}

		now := time.Now()
		for key, aliasName := range aliasNames {
			if key == "" {
				continue
			}
			if aliasName = strings.TrimSpace(aliasName); aliasName == "" {
				aliasName = key
			}
			payload.Aliases = append(payload.Aliases, key)
			var existing models.JavTagAlias
			err := tx.Where("alias_norm = ?", key).First(&existing).Error
			switch {
			case errors.Is(err, gorm.ErrRecordNotFound):
				if createErr := tx.Create(&models.JavTagAlias{Alias: aliasName, AliasNorm: key, CanonicalTagID: targetID, CreatedAt: now, UpdatedAt: now}).Error; createErr != nil {
					return fmt.Errorf("create alias %q: %w", key, createErr)
				}
			case err != nil:
				return fmt.Errorf("find alias %q: %w", key, err)
			default:
				if upErr := tx.Model(&models.JavTagAlias{}).Where("id = ?", existing.ID).Update("canonical_tag_id", targetID).Error; upErr != nil {
					return fmt.Errorf("retarget alias %q: %w", key, upErr)
				}
			}
		}

		encoded, err := json.Marshal(payload)
		if err != nil {
			return fmt.Errorf("encode merge payload: %w", err)
		}
		log = models.JavTagMergeLog{
			TargetTagID: targetID,
			TargetName:  target.Name,
			SourceNames: strings.Join(names, "、"),
			Payload:     string(encoded),
			CreatedAt:   now,
			UpdatedAt:   now,
		}
		if err := tx.Create(&log).Error; err != nil {
			return fmt.Errorf("write merge log: %w", err)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return &log, nil
}

// ListJavTagMergeLogs returns recent merges, newest first.
func (store *Store) ListJavTagMergeLogs(ctx context.Context, limit int) ([]models.JavTagMergeLog, error) {
	if limit <= 0 || limit > 200 {
		limit = 30
	}
	rows := []models.JavTagMergeLog{}
	if err := store.conn.WithContext(ctx).Order("id DESC").Limit(limit).Find(&rows).Error; err != nil {
		return nil, fmt.Errorf("list merge logs: %w", err)
	}
	return rows, nil
}

// UndoJavTagMerge restores the pre-merge state of one merge: source tags are
// recreated with their mappings, mappings inserted on the target are removed and
// the aliases created by that merge are deleted.
func (store *Store) UndoJavTagMerge(ctx context.Context, logID int64) error {
	return store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var entry models.JavTagMergeLog
		if err := tx.First(&entry, logID).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return fmt.Errorf("merge log %d not found", logID)
			}
			return fmt.Errorf("load merge log: %w", err)
		}
		if entry.Undone {
			return fmt.Errorf("merge log %d was already undone", logID)
		}
		var payload javTagMergePayload
		if err := json.Unmarshal([]byte(entry.Payload), &payload); err != nil {
			return fmt.Errorf("decode merge payload: %w", err)
		}

		for _, inserted := range payload.Inserted {
			if err := tx.Where("jav_tag_id = ? AND jav_id = ? AND provider = ?", entry.TargetTagID, inserted.JavID, inserted.Provider).
				Delete(&models.JavTagMap{}).Error; err != nil {
				return fmt.Errorf("remove moved mapping: %w", err)
			}
		}

		now := time.Now()
		for _, source := range payload.Sources {
			var existing models.JavTag
			err := tx.Where("name = ?", source.Name).Order("is_user DESC").First(&existing).Error
			if errors.Is(err, gorm.ErrRecordNotFound) {
				existing = models.JavTag{
					Name: source.Name, IsUser: source.IsUser, CategoryID: source.CategoryID,
					SortOrder: source.SortOrder, CreatedAt: now, UpdatedAt: now,
				}
				if createErr := tx.Create(&existing).Error; createErr != nil {
					return fmt.Errorf("recreate tag %q: %w", source.Name, createErr)
				}
			} else if err != nil {
				return fmt.Errorf("load tag %q: %w", source.Name, err)
			}
			for _, moved := range payload.Moved {
				if moved.SourceID != source.ID {
					continue
				}
				var dup int64
				if err := tx.Model(&models.JavTagMap{}).
					Where("jav_tag_id = ? AND jav_id = ? AND provider = ?", existing.ID, moved.JavID, moved.Provider).
					Count(&dup).Error; err != nil {
					return fmt.Errorf("check mapping: %w", err)
				}
				if dup > 0 {
					continue
				}
				if err := tx.Create(&models.JavTagMap{JavID: moved.JavID, JavTagID: existing.ID, Provider: moved.Provider, CreatedAt: now}).Error; err != nil {
					return fmt.Errorf("restore mapping for %q: %w", source.Name, err)
				}
			}
		}

		for _, key := range payload.Aliases {
			if err := tx.Where("alias_norm = ? AND canonical_tag_id = ?", key, entry.TargetTagID).
				Delete(&models.JavTagAlias{}).Error; err != nil {
				return fmt.Errorf("delete alias %q: %w", key, err)
			}
		}

		if err := tx.Model(&models.JavTagMergeLog{}).Where("id = ?", entry.ID).
			Updates(map[string]any{"undone": true, "updated_at": now}).Error; err != nil {
			return fmt.Errorf("mark merge log undone: %w", err)
		}
		return nil
	})
}
