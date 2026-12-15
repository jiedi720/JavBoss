package migrations

import (
	"context"
	"database/sql"

	"github.com/pressly/goose/v3"
)

func init() {
	goose.AddNamedMigrationContext("202612160001_add_jav_orgasm_record.go", addJavOrgasmRecord, irreversibleMigration)
}

// addJavOrgasmRecord stores one timestamp per recorded orgasm so the ranking
// can show every record on hover. Existing jav rows only kept a total count and
// the latest orgasm_at, so backfill count-1 unknown (0) records plus the known
// latest timestamp.
func addJavOrgasmRecord(ctx context.Context, tx *sql.Tx) error {
	if err := execStatements(ctx, tx,
		`CREATE TABLE IF NOT EXISTS "jav_orgasm_record" (
			"id" integer PRIMARY KEY AUTOINCREMENT,
			"jav_id" integer NOT NULL,
			"recorded_at" integer NOT NULL DEFAULT 0
		)`,
		`CREATE INDEX IF NOT EXISTS "idx_jav_orgasm_record_jav_id"
		 ON "jav_orgasm_record" ("jav_id", "recorded_at" DESC, "id" DESC)`,
	); err != nil {
		return err
	}
	rows, err := tx.QueryContext(ctx,
		`SELECT id, orgasm_count, orgasm_at FROM jav WHERE orgasm_count > 0`)
	if err != nil {
		return err
	}
	type legacyRow struct {
		id    int64
		count int
		at    int64
	}
	var legacy []legacyRow
	for rows.Next() {
		var row legacyRow
		if err := rows.Scan(&row.id, &row.count, &row.at); err != nil {
			rows.Close()
			return err
		}
		legacy = append(legacy, row)
	}
	if err := rows.Close(); err != nil {
		return err
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for _, row := range legacy {
		for i := 0; i < row.count-1; i++ {
			if err := execDB(ctx, tx,
				`INSERT INTO "jav_orgasm_record" ("jav_id", "recorded_at") VALUES (?, 0)`,
				row.id,
			); err != nil {
				return err
			}
		}
		if err := execDB(ctx, tx,
			`INSERT INTO "jav_orgasm_record" ("jav_id", "recorded_at") VALUES (?, ?)`,
			row.id, row.at,
		); err != nil {
			return err
		}
	}
	return nil
}
