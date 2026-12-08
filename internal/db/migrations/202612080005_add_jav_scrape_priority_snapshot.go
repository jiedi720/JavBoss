package migrations

import (
	"context"
	"database/sql"

	"github.com/pressly/goose/v3"
)

func init() {
	goose.AddNamedMigrationContext("202612080005_add_jav_scrape_priority_snapshot.go", addJavScrapePrioritySnapshot, irreversibleMigration)
}

// addJavScrapePrioritySnapshot stores named copies of the five scrape source
// priority lists, so a reorder can be rolled back.
func addJavScrapePrioritySnapshot(ctx context.Context, tx *sql.Tx) error {
	return execStatements(ctx, tx,
		`CREATE TABLE IF NOT EXISTS "jav_scrape_priority_snapshot" (
			"id" integer PRIMARY KEY AUTOINCREMENT,
			"name" text NOT NULL DEFAULT '',
			"payload" text NOT NULL DEFAULT '',
			"created_at" datetime,
			"updated_at" datetime
		)`,
	)
}
