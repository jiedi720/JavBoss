package migrations

import (
	"context"
	"database/sql"

	"github.com/pressly/goose/v3"
)

func init() {
	goose.AddNamedMigrationContext("202611240001_add_jav_description_translation_meta.go", addJavDescriptionTranslationMeta, irreversibleMigration)
}

// addJavDescriptionTranslationMeta records when a synopsis translation was made
// and how long it took, so the detail page can show both beside the model name.
func addJavDescriptionTranslationMeta(ctx context.Context, tx *sql.Tx) error {
	columns := []struct{ name, decl string }{
		{"description_translation_at", "integer NOT NULL DEFAULT 0"},
		{"description_translation_ms", "integer NOT NULL DEFAULT 0"},
	}
	for _, col := range columns {
		if err := addColumnIfMissing(ctx, tx, "jav", col.name, col.decl); err != nil {
			return err
		}
	}
	return nil
}
