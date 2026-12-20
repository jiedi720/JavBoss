package db

import (
	"context"

	"gorm.io/gorm"
)

// SQLite cannot upgrade a deferred WAL read snapshot after a concurrent
// progress write. A zero-row UPDATE reserves the writer before the first
// read, so busy_timeout applies without holding a lock over network I/O.
func (s *Store) movieWrite(ctx context.Context, fn func(*gorm.DB) error) error {
	return s.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Exec("UPDATE jav SET code=code WHERE 0").Error; err != nil {
			return err
		}
		return fn(tx)
	})
}
