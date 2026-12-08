package migrations

import (
	"context"
	"database/sql"

	"github.com/pressly/goose/v3"
)

func init() {
	goose.AddNamedMigrationContext("202611230001_add_jav_description_translation.go", addJavDescriptionTranslation, irreversibleMigration)
}

// addJavDescriptionTranslation keeps the AI translation beside the scraped
// synopsis so the original text is never overwritten, and remembers which
// model produced it plus the source it was translated from (for staleness).
func addJavDescriptionTranslation(ctx context.Context, tx *sql.Tx) error {
	columns := []struct{ name, decl string }{
		{"zh_description", "text NOT NULL DEFAULT ''"},
		{"description_translation_model", "text NOT NULL DEFAULT ''"},
		{"description_translation_source", "text NOT NULL DEFAULT ''"},
	}
	for _, col := range columns {
		if err := addColumnIfMissing(ctx, tx, "jav", col.name, col.decl); err != nil {
			return err
		}
	}
	return nil
}
