package migrations

import (
	"context"
	"database/sql"

	"github.com/pressly/goose/v3"
)

func init() {
	goose.AddNamedMigrationContext("202611190001_add_jav_description.go", addJavDescription, irreversibleMigration)
}

// addJavDescription stores the scraped synopsis so the detail page can show it
// above the related videos.
func addJavDescription(ctx context.Context, tx *sql.Tx) error {
	return addColumnIfMissing(ctx, tx, "jav", "description", "text NOT NULL DEFAULT \"\"")
}
