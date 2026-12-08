package migrations

import (
	"context"
	"database/sql"

	"github.com/pressly/goose/v3"
)

func init() {
	goose.AddNamedMigrationContext("202612080001_add_jav_tag_color.go", addJavTagColor, irreversibleMigration)
}

// addJavTagColor lets a custom tag carry its own colour, so the tag manager can
// paint it differently from the default green/orange.
func addJavTagColor(ctx context.Context, tx *sql.Tx) error {
	return execStatements(ctx, tx,
		`ALTER TABLE "jav_tag" ADD COLUMN "color" text NOT NULL DEFAULT ''`,
	)
}
