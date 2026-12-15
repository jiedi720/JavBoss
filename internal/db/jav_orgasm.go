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
	Count   int    `json:"count"`
	LastAt  int64  `json:"last_at"`
}

// BumpJavOrgasm applies delta (+1/-1) to a title's orgasm count and returns the
// stored state after the bump. The clamp and the orgasm_at transition run in
// the UPDATE itself: a bare SELECT-then-UPDATE would let two concurrent
// decrements both read count=1 and store 0/-0, or worse resurrect a stale
// orgasm_at, because SQLite only serialises at statement granularity.
func (store *Store) BumpJavOrgasm(ctx context.Context, javID int64, delta int) (count int, lastAt int64, err error) {
	if javID <= 0 {
		return 0, 0, fmt.Errorf("jav id must be positive")
	}
	err = store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		// 三个 CASE 分支对应三种语义：清零次数把时间也清零（回到「从未记录」）、
		// +1 把时间刷新到现在、-1 但还剩次数时保留原时间。
		res := tx.Exec(
			`UPDATE jav
			 SET orgasm_count = MAX(0, orgasm_count + ?),
			     orgasm_at = CASE
			         WHEN MAX(0, orgasm_count + ?) = 0 THEN 0
			         WHEN ? > 0 THEN ?
			         ELSE orgasm_at
			     END
			 WHERE id = ?`,
			delta, delta, delta, time.Now().Unix(), javID,
		)
		if res.Error != nil {
			return res.Error
		}
		if res.RowsAffected == 0 {
			return fmt.Errorf("bump jav orgasm: %w", gorm.ErrRecordNotFound)
		}
		var row struct {
			OrgasmCount int   `gorm:"column:orgasm_count"`
			OrgasmAt    int64 `gorm:"column:orgasm_at"`
		}
		if err := tx.Model(&models.Jav{}).Where("id = ?", javID).
			Select("orgasm_count, orgasm_at").Scan(&row).Error; err != nil {
			return err
		}
		count, lastAt = row.OrgasmCount, row.OrgasmAt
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
		if err := tx.Table("jav").Where("id = ?", javID).
			Update("orgasm_at", at).Error; err != nil {
			return err
		}
		count, lastAt = row.OrgasmCount, at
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
	return rows, nil
}
