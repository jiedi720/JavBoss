package db

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"javboss/internal/models"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// javTagSnapshotMap 只存映射的四个标量字段，避免把 jav/jav_tag 整个对象序列化进去。
type javTagSnapshotMap struct {
	JavID     int64     `json:"jav_id"`
	JavTagID  int64     `json:"jav_tag_id"`
	Provider  int       `json:"provider"`
	CreatedAt time.Time `json:"created_at"`
}

// javTagSnapshotPayload 是「标签库」的一份完整快照：分类、标签、别名、作品映射。
type javTagSnapshotPayload struct {
	Categories []models.JavTagCategory `json:"categories"`
	Tags       []models.JavTag         `json:"tags"`
	Aliases    []models.JavTagAlias    `json:"aliases"`
	Maps       []javTagSnapshotMap     `json:"maps"`
}

// JavTagSnapshotSummary 是列表里显示的一行（不含 payload）。
type JavTagSnapshotSummary struct {
	ID        int64     `json:"id"`
	Name      string    `json:"name"`
	TagCount  int       `json:"tag_count"`
	MapCount  int       `json:"map_count"`
	CreatedAt time.Time `json:"created_at"`
}

// CreateJavTagSnapshot 把当前标签库整体存成一份快照。
func (store *Store) CreateJavTagSnapshot(ctx context.Context, name string) (*JavTagSnapshotSummary, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		name = "快照 " + time.Now().Format("2006-01-02 15:04")
	}
	payload := javTagSnapshotPayload{}
	if err := store.conn.WithContext(ctx).Order("id").Find(&payload.Categories).Error; err != nil {
		return nil, fmt.Errorf("snapshot categories: %w", err)
	}
	if err := store.conn.WithContext(ctx).Order("id").Find(&payload.Tags).Error; err != nil {
		return nil, fmt.Errorf("snapshot tags: %w", err)
	}
	if err := store.conn.WithContext(ctx).Order("id").Find(&payload.Aliases).Error; err != nil {
		return nil, fmt.Errorf("snapshot aliases: %w", err)
	}
	var mapRows []models.JavTagMap
	if err := store.conn.WithContext(ctx).Order("jav_id, jav_tag_id, provider").Find(&mapRows).Error; err != nil {
		return nil, fmt.Errorf("snapshot mappings: %w", err)
	}
	for _, row := range mapRows {
		payload.Maps = append(payload.Maps, javTagSnapshotMap{
			JavID: row.JavID, JavTagID: row.JavTagID, Provider: row.Provider, CreatedAt: row.CreatedAt,
		})
	}
	encoded, err := json.Marshal(payload)
	if err != nil {
		return nil, fmt.Errorf("encode snapshot: %w", err)
	}
	row := models.JavTagSnapshot{
		Name:     name,
		Payload:  string(encoded),
		TagCount: len(payload.Tags),
		MapCount: len(payload.Maps),
	}
	if err := store.conn.WithContext(ctx).Create(&row).Error; err != nil {
		return nil, fmt.Errorf("save snapshot: %w", err)
	}
	return &JavTagSnapshotSummary{
		ID: row.ID, Name: row.Name, TagCount: row.TagCount, MapCount: row.MapCount, CreatedAt: row.CreatedAt,
	}, nil
}

// ListJavTagSnapshots 列出快照（新的在前），不返回 payload。
func (store *Store) ListJavTagSnapshots(ctx context.Context) ([]JavTagSnapshotSummary, error) {
	rows := []models.JavTagSnapshot{}
	if err := store.conn.WithContext(ctx).Order("id DESC").Find(&rows).Error; err != nil {
		return nil, fmt.Errorf("list tag snapshots: %w", err)
	}
	out := make([]JavTagSnapshotSummary, 0, len(rows))
	for _, row := range rows {
		out = append(out, JavTagSnapshotSummary{
			ID: row.ID, Name: row.Name, TagCount: row.TagCount, MapCount: row.MapCount, CreatedAt: row.CreatedAt,
		})
	}
	return out, nil
}

// RestoreJavTagSnapshot 用快照覆盖当前标签库：分类、标签、别名、作品映射全部还原。
// 作品已被删除的映射会被跳过，避免把不存在的作品又挂回来。
func (store *Store) RestoreJavTagSnapshot(ctx context.Context, snapshotID int64) error {
	var row models.JavTagSnapshot
	if err := store.conn.WithContext(ctx).First(&row, snapshotID).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return fmt.Errorf("snapshot %d not found", snapshotID)
		}
		return fmt.Errorf("load snapshot: %w", err)
	}
	var payload javTagSnapshotPayload
	if err := json.Unmarshal([]byte(row.Payload), &payload); err != nil {
		return fmt.Errorf("decode snapshot: %w", err)
	}
	return store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Exec("DELETE FROM jav_tag_map").Error; err != nil {
			return fmt.Errorf("clear tag mappings: %w", err)
		}
		if err := tx.Exec("DELETE FROM jav_tag_alias").Error; err != nil {
			return fmt.Errorf("clear tag aliases: %w", err)
		}
		if err := tx.Exec("DELETE FROM jav_tag").Error; err != nil {
			return fmt.Errorf("clear tags: %w", err)
		}
		if err := tx.Exec("DELETE FROM jav_tag_category").Error; err != nil {
			return fmt.Errorf("clear tag categories: %w", err)
		}

		now := time.Now()
		for i := range payload.Categories {
			payload.Categories[i].CreatedAt = now
			payload.Categories[i].UpdatedAt = now
		}
		if len(payload.Categories) > 0 {
			if err := tx.Clauses(clause.OnConflict{DoNothing: true}).CreateInBatches(&payload.Categories, 200).Error; err != nil {
				return fmt.Errorf("restore tag categories: %w", err)
			}
		}
		for i := range payload.Tags {
			payload.Tags[i].CreatedAt = now
			payload.Tags[i].UpdatedAt = now
		}
		if len(payload.Tags) > 0 {
			if err := tx.Clauses(clause.OnConflict{DoNothing: true}).CreateInBatches(&payload.Tags, 200).Error; err != nil {
				return fmt.Errorf("restore tags: %w", err)
			}
		}
		for i := range payload.Aliases {
			payload.Aliases[i].CreatedAt = now
			payload.Aliases[i].UpdatedAt = now
		}
		if len(payload.Aliases) > 0 {
			if err := tx.Clauses(clause.OnConflict{DoNothing: true}).CreateInBatches(&payload.Aliases, 200).Error; err != nil {
				return fmt.Errorf("restore tag aliases: %w", err)
			}
		}
		if len(payload.Maps) > 0 {
			var existing []int64
			if err := tx.Model(&models.Jav{}).Pluck("id", &existing).Error; err != nil {
				return fmt.Errorf("load jav ids: %w", err)
			}
			alive := make(map[int64]struct{}, len(existing))
			for _, id := range existing {
				alive[id] = struct{}{}
			}
			// 用 INSERT OR IGNORE 写映射：快照之间可能有重复三元组，
			// 直接批量 Create 会撞唯一索引把整次恢复回滚掉。
			for _, row := range payload.Maps {
				if _, ok := alive[row.JavID]; !ok {
					continue
				}
				if err := tx.Exec(
					"INSERT OR IGNORE INTO jav_tag_map (jav_id, jav_tag_id, provider, created_at) VALUES (?, ?, ?, ?)",
					row.JavID, row.JavTagID, row.Provider, now,
				).Error; err != nil {
					return fmt.Errorf("restore tag mapping %d/%d: %w", row.JavID, row.JavTagID, err)
				}
			}
		}
		return nil
	})
}

// DeleteJavTagSnapshot 删除一份快照。
func (store *Store) DeleteJavTagSnapshot(ctx context.Context, snapshotID int64) error {
	if snapshotID <= 0 {
		return errors.New("snapshot id is required")
	}
	if err := store.conn.WithContext(ctx).Delete(&models.JavTagSnapshot{}, snapshotID).Error; err != nil {
		return fmt.Errorf("delete tag snapshot: %w", err)
	}
	return nil
}
