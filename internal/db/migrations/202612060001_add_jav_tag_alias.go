package migrations

import (
	"context"
	"database/sql"

	"github.com/pressly/goose/v3"
)

func init() {
	goose.AddNamedMigrationContext("202612060001_add_jav_tag_alias.go", addJavTagAlias, irreversibleMigration)
}

// addJavTagAlias stores "this spelling means that tag" so future scrapes fold
// every variant (パンスト / パンティストッキング / 丝袜) onto one canonical tag
// instead of piling up duplicates.
func addJavTagAlias(ctx context.Context, tx *sql.Tx) error {
	return execStatements(ctx, tx,
		`CREATE TABLE IF NOT EXISTS "jav_tag_alias" (
			"id" integer PRIMARY KEY AUTOINCREMENT,
			"alias" text NOT NULL DEFAULT '',
			"alias_norm" text NOT NULL DEFAULT '',
			"canonical_tag_id" integer NOT NULL DEFAULT 0,
			"created_at" datetime,
			"updated_at" datetime
		)`,
		`CREATE UNIQUE INDEX IF NOT EXISTS "idx_jav_tag_alias_norm" ON "jav_tag_alias" ("alias_norm")`,
		`CREATE INDEX IF NOT EXISTS "idx_jav_tag_alias_canonical" ON "jav_tag_alias" ("canonical_tag_id")`,
		// Merge history keeps an undo path: merged mappings, aliases created and
		// the source tags themselves are snapshotted as JSON.
		`CREATE TABLE IF NOT EXISTS "jav_tag_merge_log" (
			"id" integer PRIMARY KEY AUTOINCREMENT,
			"target_tag_id" integer NOT NULL DEFAULT 0,
			"target_name" text NOT NULL DEFAULT '',
			"source_names" text NOT NULL DEFAULT '',
			"payload" text NOT NULL DEFAULT '',
			"undone" integer NOT NULL DEFAULT 0,
			"created_at" datetime,
			"updated_at" datetime
		)`,
	)
}
