package migrations

import (
	"context"
	"database/sql"

	"github.com/pressly/goose/v3"
)

func init() {
	goose.AddNamedMigrationContext("202612300001_add_jav_idol_weight_kg.go", addJavIdolWeightKG, irreversibleMigration)
}

func addJavIdolWeightKG(ctx context.Context, tx *sql.Tx) error {
	return execStatements(ctx, tx,
		`ALTER TABLE jav_idol ADD COLUMN weight_kg integer`,
	)
}
