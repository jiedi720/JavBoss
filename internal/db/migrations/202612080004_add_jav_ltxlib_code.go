package migrations

import (
	"context"
	"database/sql"

	"github.com/pressly/goose/v3"
)

func init() {
	goose.AddNamedMigrationContext("202612080004_add_jav_ltxlib_code.go", addJavLtxlibCode, irreversibleMigration)
}

// addJavLtxlibCode caches which codes ltxlib (Jasna-LTX) already carries,
// so the library can tag them without hitting the site each time.
func addJavLtxlibCode(ctx context.Context, tx *sql.Tx) error {
	return execStatements(ctx, tx,
		`CREATE TABLE IF NOT EXISTS "jav_ltxlib_code" (
			"code" text PRIMARY KEY,
			"in_library" integer NOT NULL DEFAULT 0,
			"checked_at" datetime,
			"source" text NOT NULL DEFAULT ''
		)`,
	)
}
