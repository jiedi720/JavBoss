package migrations

import (
	"context"
	"database/sql"

	"github.com/pressly/goose/v3"
)

func init() {
	goose.AddNamedMigrationContext("202612240001_add_directory_sort_order.go", addDirectorySortOrder, irreversibleMigration)
}

func addDirectorySortOrder(ctx context.Context, tx *sql.Tx) error {
	return execStatements(ctx, tx,
		`ALTER TABLE directory ADD COLUMN sort_order integer NOT NULL DEFAULT 0`,
		`UPDATE directory SET sort_order = id`,
	)
}
