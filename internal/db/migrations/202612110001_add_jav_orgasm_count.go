package migrations

import (
	"context"
	"database/sql"

	"github.com/pressly/goose/v3"
)

func init() {
	goose.AddNamedMigrationContext("202612110001_add_jav_orgasm_count.go", addJavOrgasmCount, irreversibleMigration)
}

// addJavOrgasmCount caches per-title orgasm tallies on the jav row itself, so
// the list sort "orgasm" and the cumulative orgasm ranking work without a
// separate event table. orgasm_at is unix seconds; 0 means never recorded.
func addJavOrgasmCount(ctx context.Context, tx *sql.Tx) error {
	return execStatements(ctx, tx,
		`ALTER TABLE "jav" ADD COLUMN "orgasm_count" integer NOT NULL DEFAULT 0`,
		`ALTER TABLE "jav" ADD COLUMN "orgasm_at" integer NOT NULL DEFAULT 0`,
	)
}
