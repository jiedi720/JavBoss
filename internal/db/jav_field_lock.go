package db

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"gorm.io/gorm"

	"javboss/internal/models"
)

// ErrJavFieldLocked 表示该字段被用户锁定，刮削结果不能写进去。
var ErrJavFieldLocked = errors.New("jav field locked")

// 可锁定的字段名（与刮削字段 key 一致）。
var javLockableFields = map[string]bool{
	"code":          true,
	"title":         true,
	"description":   true,
	"release_unix":  true,
	"duration_min":  true,
	"is_uncensored": true,
	"studio":        true,
	"series":        true,
	"actors":        true,
	"tags":          true,
}

// NormalizeJavLockField 校验并规范化字段名。
func NormalizeJavLockField(field string) (string, error) {
	field = strings.ToLower(strings.TrimSpace(field))
	if field == "actresses" {
		field = "actors"
	}
	if !javLockableFields[field] {
		return "", fmt.Errorf("field %q cannot be locked", field)
	}
	return field, nil
}

// JavFieldLocks 返回某部作品被锁定的字段列表。
func (store *Store) JavFieldLocks(ctx context.Context, javID int64) ([]string, error) {
	var rows []models.JavFieldLock
	if err := store.conn.WithContext(ctx).Where("jav_id = ?", javID).Find(&rows).Error; err != nil {
		return nil, err
	}
	fields := make([]string, 0, len(rows))
	for _, row := range rows {
		fields = append(fields, row.Field)
	}
	return fields, nil
}

// SetJavFieldLock 打开/关闭某字段的锁定。
func (store *Store) SetJavFieldLock(ctx context.Context, javID int64, field string, locked bool) ([]string, error) {
	field, err := NormalizeJavLockField(field)
	if err != nil {
		return nil, err
	}
	err = store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if !locked {
			return tx.Where("jav_id = ? AND field = ?", javID, field).
				Delete(&models.JavFieldLock{}).Error
		}
		var count int64
		if err := tx.Model(&models.JavFieldLock{}).
			Where("jav_id = ? AND field = ?", javID, field).Count(&count).Error; err != nil {
			return err
		}
		if count > 0 {
			return nil
		}
		return tx.Create(&models.JavFieldLock{JavID: javID, Field: field}).Error
	})
	if err != nil {
		return nil, err
	}
	return store.JavFieldLocks(ctx, javID)
}

// javFieldLockedTx 判断字段是否被锁。
func javFieldLockedTx(tx *gorm.DB, javID int64, field string) (bool, error) {
	normalized, err := NormalizeJavLockField(field)
	if err != nil {
		// 不可锁的字段（封面、截图等）永远不算锁定。
		return false, nil
	}
	var count int64
	err = tx.Model(&models.JavFieldLock{}).
		Where("jav_id = ? AND field = ?", javID, normalized).
		Count(&count).Error
	return count > 0, err
}

// javLockedFields 一次性取回该作品的全部锁定字段，供批量刮削跳过。
func (store *Store) javLockedFields(javID int64) map[string]bool {
	rows, err := store.JavFieldLocks(context.Background(), javID)
	if err != nil {
		return nil
	}
	locks := make(map[string]bool, len(rows))
	for _, field := range rows {
		locks[field] = true
	}
	return locks
}
