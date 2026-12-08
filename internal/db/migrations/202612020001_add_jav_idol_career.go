package migrations

import (
	"context"
	"database/sql"

	"github.com/pressly/goose/v3"
)

func init() {
	goose.AddNamedMigrationContext("202612020001_add_jav_idol_career.go", addJavIdolCareer, irreversibleMigration)
}

// addJavIdolCareer stores the actress's AV出演期間 from her profile: the debut
// year and the year she retired. career_checked_at keeps the crawler from
// asking the same profile again every night.
func addJavIdolCareer(ctx context.Context, tx *sql.Tx) error {
	columns := []struct{ name, decl string }{
		{"debut_year", "integer"},
		{"retire_year", "integer"},
		{"career_checked_at", "datetime"},
	}
	for _, col := range columns {
		if err := addColumnIfMissing(ctx, tx, "jav_idol", col.name, col.decl); err != nil {
			return err
		}
	}
	return nil
}
