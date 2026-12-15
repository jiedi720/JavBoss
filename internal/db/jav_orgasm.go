package db

import (
	"context"
	"errors"
	"fmt"
	"time"

	"javboss/internal/models"

	"gorm.io/gorm"
)

// ErrOrgasmNotRecorded 表示作品还没有高潮次数，单独改时间没有意义。
var ErrOrgasmNotRecorded = errors.New("orgasm count is zero")

// JavOrgasmRankingEntry is one row of the cumulative orgasm-count ranking.
type JavOrgasmRankingEntry struct {
	JavID   int64  `json:"jav_id"`
	Code    string `json:"code"`
	Title   string `json:"title"`
	ZhTitle string `json:"zh_title"`
	Count   int     `json:"count"`
	LastAt  int64   `json:"last_at"`
	Times   []int64 `json:"times"`
}

// BumpJavOrgasm applies delta (+1/-1) to a title's orgasm count, records one
// timestamp per +1, and returns the stored state after the bump. -1 removes
// the most recent timestamp; when the count reaches zero both fields reset.
func (store *Store) BumpJavOrgasm(ctx context.Context, javID int64, delta int) (count int, lastAt int64, err error) {
	if javID <= 0 {
		return 0, 0, fmt.Errorf("jav id must be positive")
	}
	if delta == 0 {
		return 0, 0, fmt.Errorf("delta must not be zero")
	}
	err = store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var row struct {
			OrgasmCount int   `gorm:"column:orgasm_count"`
			OrgasmAt    int64 `gorm:"column:orgasm_at"`
		}
		if err := tx.Table("jav").Select("orgasm_count, orgasm_at").
			Where("id = ?", javID).Take(&row).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return fmt.Errorf("bump jav orgasm: %w", gorm.ErrRecordNotFound)
			}
			return err
		}
		if delta > 0 {
			now := time.Now().Unix()
			for i := 0; i < delta; i++ {
				if err := tx.Exec(
					`INSERT INTO jav_orgasm_record (jav_id, recorded_at) VALUES (?, ?)`,
					javID, now,
				).Error; err != nil {
					return err
				}
			}
			if err := tx.Exec(
				`UPDATE jav SET orgasm_count = orgasm_count + ?, orgasm_at = ? WHERE id = ?`,
				delta, now, javID,
			).Error; err != nil {
				return err
			}
			count, lastAt = row.OrgasmCount+delta, now
			return nil
		}
		if row.OrgasmCount <= 0 {
			if err := tx.Exec(
				`UPDATE jav SET orgasm_count = 0, orgasm_at = 0 WHERE id = ?`, javID,
			).Error; err != nil {
				return err
			}
			count, lastAt = 0, 0
			return nil
		}
		removes := -delta
		if removes > row.OrgasmCount {
			removes = row.OrgasmCount
		}
		for i := 0; i < removes; i++ {
			if err := tx.Exec(
				`DELETE FROM jav_orgasm_record
				 WHERE id = (
				   SELECT id FROM jav_orgasm_record
				   WHERE jav_id = ? ORDER BY recorded_at DESC, id DESC LIMIT 1
				 )`,
				javID,
			).Error; err != nil {
				return err
			}
		}
		nextCount := row.OrgasmCount - removes
		nextAt := int64(0)
		if nextCount > 0 {
			if err := tx.Table("jav_orgasm_record").
				Select("COALESCE(MAX(recorded_at), 0)").
				Where("jav_id = ?", javID).Scan(&nextAt).Error; err != nil {
				return err
			}
			// 兼容没有事件表的旧数据（迁移后不会出现）；拿不到记录时保留原时间。
			if nextAt == 0 {
				nextAt = row.OrgasmAt
			}
		}
		if err := tx.Exec(
			`UPDATE jav SET orgasm_count = ?, orgasm_at = ? WHERE id = ?`,
			nextCount, nextAt, javID,
		).Error; err != nil {
			return err
		}
		count, lastAt = nextCount, nextAt
		return nil
	})
	if err != nil {
		return 0, 0, err
	}
	return count, lastAt, nil
}

// SetJavOrgasmAt 手动修改某部作品「最近一次高潮」的时间戳（秒）。
// 只有已经记过次数（count > 0）才允许改；未记录时返回 ErrOrgasmNotRecorded。
func (store *Store) SetJavOrgasmAt(ctx context.Context, javID int64, at int64) (count int, lastAt int64, err error) {
	if javID <= 0 {
		return 0, 0, fmt.Errorf("jav id must be positive")
	}
	if at <= 0 {
		return 0, 0, fmt.Errorf("orgasm time must be positive")
	}
	err = store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var row struct {
			OrgasmCount int   `gorm:"column:orgasm_count"`
			OrgasmAt    int64 `gorm:"column:orgasm_at"`
		}
		if err := tx.Table("jav").Select("orgasm_count, orgasm_at").
			Where("id = ?", javID).Take(&row).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return fmt.Errorf("set jav orgasm at: %w", gorm.ErrRecordNotFound)
			}
			return err
		}
		if row.OrgasmCount <= 0 {
			return ErrOrgasmNotRecorded
		}
		var rec struct {
			ID int64 `gorm:"column:id"`
		}
		err := tx.Table("jav_orgasm_record").Select("id").
			Where("jav_id = ?", javID).Order("recorded_at DESC, id DESC").
			Limit(1).Take(&rec).Error
		switch {
		case errors.Is(err, gorm.ErrRecordNotFound):
			if err := tx.Exec(
				`INSERT INTO jav_orgasm_record (jav_id, recorded_at) VALUES (?, ?)`,
				javID, at,
			).Error; err != nil {
				return err
			}
		case err != nil:
			return err
		default:
			if err := tx.Exec(
				`UPDATE jav_orgasm_record SET recorded_at = ? WHERE id = ?`,
				at, rec.ID,
			).Error; err != nil {
				return err
			}
		}
		nextAt := int64(0)
		if err := tx.Table("jav_orgasm_record").
			Select("COALESCE(MAX(recorded_at), 0)").
			Where("jav_id = ?", javID).Scan(&nextAt).Error; err != nil {
			return err
		}
		if err := tx.Exec(
			`UPDATE jav SET orgasm_at = ? WHERE id = ?`, nextAt, javID,
		).Error; err != nil {
			return err
		}
		count, lastAt = row.OrgasmCount, nextAt
		return nil
	})
	if err != nil {
		return 0, 0, err
	}
	return count, lastAt, nil
}

// JavOrgasmRanking lists titles with at least one recorded orgasm, most first.
// Unlike the watch ranking it ignores the time window: the count itself is a
// cumulative tally, so the board always shows the all-time top titles.
func (store *Store) JavOrgasmRanking(ctx context.Context, limit int) ([]JavOrgasmRankingEntry, error) {
	if limit <= 0 || limit > 200 {
		limit = 12
	}
	var rows []JavOrgasmRankingEntry
	err := store.conn.WithContext(ctx).
		Model(&models.Jav{}).
		Select("id AS jav_id, code, COALESCE(title, '') AS title, COALESCE(zh_title, '') AS zh_title, orgasm_count AS count, orgasm_at AS last_at").
		Where("orgasm_count > 0").
		Order("orgasm_count DESC, code ASC").
		Limit(limit).
		Scan(&rows).Error
	if err != nil {
		return nil, err
	}
	if rows == nil {
		rows = []JavOrgasmRankingEntry{}
	}
	if len(rows) > 0 {
		ids := make([]int64, 0, len(rows))
		for _, row := range rows {
			ids = append(ids, row.JavID)
		}
		var records []struct {
			JavID      int64 `gorm:"column:jav_id"`
			RecordedAt int64 `gorm:"column:recorded_at"`
		}
		if err := store.conn.WithContext(ctx).
			Table("jav_orgasm_record").
			Select("jav_id, recorded_at").
			Where("jav_id IN ?", ids).
			Order("jav_id ASC, recorded_at DESC, id DESC").
			Scan(&records).Error; err != nil {
			return nil, err
		}
		timesByJav := make(map[int64][]int64, len(rows))
		for _, record := range records {
			timesByJav[record.JavID] = append(timesByJav[record.JavID], record.RecordedAt)
		}
		for i := range rows {
			times := timesByJav[rows[i].JavID]
			if times == nil {
				times = []int64{}
			}
			rows[i].Times = times
		}
	}
	return rows, nil
}
