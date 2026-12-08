package migrations

import (
	"context"
	"database/sql"

	"github.com/pressly/goose/v3"
)

func init() {
	goose.AddNamedMigrationContext(
		"202611170001_split_jav_idol_name_unique.go",
		splitJavIdolNameUnique,
		irreversibleMigration,
	)
}

// splitJavIdolNameUnique lets a male and a female actor share one display name.
// The old index was unique on name alone, so creating a male actor whose name
// already belonged to a female (or the reverse) failed at the storage layer.
func splitJavIdolNameUnique(ctx context.Context, tx *sql.Tx) error {
	return execStatements(ctx, tx,
		`DROP INDEX IF EXISTS idx_jav_idol_name`,
		`CREATE UNIQUE INDEX IF NOT EXISTS idx_jav_idol_name_gender ON jav_idol(name, gender)`,
	)
}
