package migrations

import (
	"context"
	"database/sql"

	"github.com/pressly/goose/v3"
)

func init() {
	goose.AddNamedMigrationContext("202612160002_add_jav_favorite_ltxlib_sync.go", addJavFavoriteLtxlibSync, irreversibleMigration)
}

// Persists the ltxlib 片单 id/editKey per JavBoss favorite group so repeated
// syncs update the same list instead of creating a new one, and the latest sync
// status can be shown in the UI.
func addJavFavoriteLtxlibSync(ctx context.Context, tx *sql.Tx) error {
	return execStatements(ctx, tx,
		`CREATE TABLE IF NOT EXISTS "jav_favorite_ltxlib_sync" (
			"entity_type" text NOT NULL,
			"group_id" integer NOT NULL,
			"list_id" text NOT NULL DEFAULT '',
			"edit_key" text NOT NULL DEFAULT '',
			"version" integer NOT NULL DEFAULT 0,
			"state" text NOT NULL DEFAULT 'idle',
			"requested_at" integer NOT NULL DEFAULT 0,
			"started_at" integer NOT NULL DEFAULT 0,
			"finished_at" integer NOT NULL DEFAULT 0,
			"total" integer NOT NULL DEFAULT 0,
			"matched" integer NOT NULL DEFAULT 0,
			"action" text NOT NULL DEFAULT '',
			"message" text NOT NULL DEFAULT '',
			"error" text NOT NULL DEFAULT '',
			"updated_at" integer NOT NULL DEFAULT 0,
			PRIMARY KEY ("entity_type", "group_id")
		)`,
	)
}
