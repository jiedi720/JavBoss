package migrations

import (
	"context"
	"database/sql"

	"github.com/pressly/goose/v3"
)

func init() {
	goose.AddNamedMigrationContext("202611190002_add_jav_scrape_snapshot.go", addJavScrapeSnapshot, irreversibleMigration)
}

// addJavScrapeSnapshot keeps the result of each manual rescrape so the page can
// show earlier runs.
func addJavScrapeSnapshot(ctx context.Context, tx *sql.Tx) error {
	return execStatements(ctx, tx,
		`CREATE TABLE IF NOT EXISTS "jav_scrape_snapshot" (
			"id" integer PRIMARY KEY AUTOINCREMENT,
			"jav_id" integer,
			"code" text,
			"payload" text NOT NULL,
			"created_at" datetime
		)`,
		`CREATE INDEX IF NOT EXISTS "idx_jav_scrape_snapshot_jav_id" ON "jav_scrape_snapshot"("jav_id")`,
	)
}
