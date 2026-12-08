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
)

// scrapepriorityKeys 是快照覆盖的配置键：四类作品的源优先级。
var scrapePriorityKeys = []string{
	"jav_scrape_priority_censored",
	"jav_scrape_priority_uncensored",
	"jav_scrape_priority_amateur",
	"jav_scrape_priority_fc2",
}

// ScrapePrioritySnapshotSummary 是列表里的一行。
type ScrapePrioritySnapshotSummary struct {
	ID        int64     `json:"id"`
	Name      string    `json:"name"`
	CreatedAt time.Time `json:"created_at"`
}

// CreateScrapePrioritySnapshot 把当前的刮削源顺序整体存一份。
func (store *Store) CreateScrapePrioritySnapshot(ctx context.Context, name string) (*ScrapePrioritySnapshotSummary, error) {
	cfg, err := store.ListConfig(ctx)
	if err != nil {
		return nil, err
	}
	payload := make(map[string]string, len(scrapePriorityKeys))
	for _, key := range scrapePriorityKeys {
		payload[key] = cfg[key]
	}
	encoded, err := json.Marshal(payload)
	if err != nil {
		return nil, fmt.Errorf("encode scrape priority snapshot: %w", err)
	}
	name = strings.TrimSpace(name)
	if name == "" {
		name = "刮削顺序 " + time.Now().Format("2006-01-02 15:04")
	}
	row := models.JavScrapePrioritySnapshot{Name: name, Payload: string(encoded)}
	if err := store.conn.WithContext(ctx).Create(&row).Error; err != nil {
		return nil, fmt.Errorf("save scrape priority snapshot: %w", err)
	}
	return &ScrapePrioritySnapshotSummary{ID: row.ID, Name: row.Name, CreatedAt: row.CreatedAt}, nil
}

// ListScrapePrioritySnapshots 列出所有快照，新的在前。
func (store *Store) ListScrapePrioritySnapshots(ctx context.Context) ([]ScrapePrioritySnapshotSummary, error) {
	rows := []models.JavScrapePrioritySnapshot{}
	if err := store.conn.WithContext(ctx).Order("id DESC").Find(&rows).Error; err != nil {
		return nil, fmt.Errorf("list scrape priority snapshots: %w", err)
	}
	out := make([]ScrapePrioritySnapshotSummary, 0, len(rows))
	for _, row := range rows {
		out = append(out, ScrapePrioritySnapshotSummary{ID: row.ID, Name: row.Name, CreatedAt: row.CreatedAt})
	}
	return out, nil
}

// RestoreScrapePrioritySnapshot 把快照里的顺序写回配置（只写快照里有的键）。
func (store *Store) RestoreScrapePrioritySnapshot(ctx context.Context, snapshotID int64) error {
	var row models.JavScrapePrioritySnapshot
	if err := store.conn.WithContext(ctx).First(&row, snapshotID).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return fmt.Errorf("snapshot %d not found", snapshotID)
		}
		return fmt.Errorf("load scrape priority snapshot: %w", err)
	}
	var payload map[string]string
	if err := json.Unmarshal([]byte(row.Payload), &payload); err != nil {
		return fmt.Errorf("decode scrape priority snapshot: %w", err)
	}
	entries := make(map[string]string, len(payload))
	for _, key := range scrapePriorityKeys {
		if value, ok := payload[key]; ok {
			entries[key] = value
		}
	}
	if len(entries) == 0 {
		return errors.New("snapshot has no priority lists")
	}
	return store.UpsertConfig(ctx, entries)
}

// DeleteScrapePrioritySnapshot 删除一份快照。
func (store *Store) DeleteScrapePrioritySnapshot(ctx context.Context, snapshotID int64) error {
	if snapshotID <= 0 {
		return errors.New("snapshot id is required")
	}
	return store.conn.WithContext(ctx).Delete(&models.JavScrapePrioritySnapshot{}, snapshotID).Error
}
