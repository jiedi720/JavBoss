package migrations

import (
	"context"
	"database/sql"

	"github.com/pressly/goose/v3"
)

func init() {
	goose.AddNamedMigrationContext("202612050001_add_jav_tag_sort_order.go", addJavTagSortOrder, irreversibleMigration)
}

// addJavTagSortOrder lets the tag manager keep a manual order inside each
// category instead of always falling back to count/name sorting.
func addJavTagSortOrder(ctx context.Context, tx *sql.Tx) error {
	return execStatements(ctx, tx,
		`ALTER TABLE "jav_tag" ADD COLUMN "sort_order" integer NOT NULL DEFAULT 0`,
	)
}
