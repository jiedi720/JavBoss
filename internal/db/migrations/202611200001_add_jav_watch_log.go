package migrations

import (
	"context"
	"database/sql"

	"github.com/pressly/goose/v3"
)

func init() {
	goose.AddNamedMigrationContext("202611200001_add_jav_watch_log.go", addJavWatchLog, irreversibleMigration)
}

// addJavWatchLog records daily watch time per title for the statistics page.
func addJavWatchLog(ctx context.Context, tx *sql.Tx) error {
	return execStatements(ctx, tx,
		`CREATE TABLE IF NOT EXISTS "jav_watch_log" (
			"id" integer PRIMARY KEY AUTOINCREMENT,
			"jav_id" integer NOT NULL,
			"watched_on" date NOT NULL,
			"seconds" integer NOT NULL DEFAULT 0,
			"created_at" datetime,
			"updated_at" datetime
		)`,
		`CREATE UNIQUE INDEX IF NOT EXISTS "idx_jav_watch_log_jav_day" ON "jav_watch_log"("watched_on","jav_id")`,
	)
}
