package migrations

import (
	"context"
	"database/sql"

	"github.com/pressly/goose/v3"
)

func init() {
	goose.AddNamedMigrationContext("202612080002_add_jav_tag_category_locked.go", addJavTagCategoryLocked, irreversibleMigration)
}

// addJavTagCategoryLocked marks a category as locked: the automatic organizer
// leaves every tag inside it alone.
func addJavTagCategoryLocked(ctx context.Context, tx *sql.Tx) error {
	return execStatements(ctx, tx,
		`ALTER TABLE "jav_tag_category" ADD COLUMN "locked" integer NOT NULL DEFAULT 0`,
	)
}
