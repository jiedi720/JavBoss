package migrations

import (
	"context"
	"database/sql"

	"github.com/pressly/goose/v3"
)

func init() {
	goose.AddNamedMigrationContext("202612030001_add_jav_field_lock.go", addJavFieldLock, irreversibleMigration)
}

// addJavFieldLock stores per-title, per-field locks so a later scrape cannot
// overwrite a value the user curated.
func addJavFieldLock(ctx context.Context, tx *sql.Tx) error {
	return execStatements(ctx, tx,
		`CREATE TABLE IF NOT EXISTS "jav_field_lock" (
			"id" integer PRIMARY KEY AUTOINCREMENT,
			"jav_id" integer NOT NULL,
			"field" text NOT NULL,
			"created_at" datetime,
			"updated_at" datetime
		)`,
		`CREATE UNIQUE INDEX IF NOT EXISTS "idx_jav_field_lock_jav_field" ON "jav_field_lock"("jav_id","field")`,
	)
}
