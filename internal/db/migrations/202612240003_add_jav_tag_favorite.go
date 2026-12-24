package migrations

import (
	"context"
	"database/sql"

	"github.com/pressly/goose/v3"
)

func init() {
	goose.AddNamedMigrationContext("202612240003_add_jav_tag_favorite.go", addJavTagFavorite, irreversibleMigration)
}

func addJavTagFavorite(ctx context.Context, tx *sql.Tx) error {
	return execStatements(ctx, tx,
		`ALTER TABLE jav_tag ADD COLUMN is_favorite integer NOT NULL DEFAULT 0`,
	)
}
