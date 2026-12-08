package migrations

import (
	"context"
	"database/sql"

	"github.com/pressly/goose/v3"
)

func init() {
	goose.AddNamedMigrationContext("202612080003_add_jav_tag_snapshot.go", addJavTagSnapshot, irreversibleMigration)
}

// addJavTagSnapshot stores whole-library tag snapshots so a bad automatic
// organize run can be rolled back.
func addJavTagSnapshot(ctx context.Context, tx *sql.Tx) error {
	return execStatements(ctx, tx,
		`CREATE TABLE IF NOT EXISTS "jav_tag_snapshot" (
			"id" integer PRIMARY KEY AUTOINCREMENT,
			"name" text NOT NULL DEFAULT '',
			"payload" text NOT NULL DEFAULT '',
			"tag_count" integer NOT NULL DEFAULT 0,
			"map_count" integer NOT NULL DEFAULT 0,
			"created_at" datetime,
			"updated_at" datetime
		)`,
	)
}
