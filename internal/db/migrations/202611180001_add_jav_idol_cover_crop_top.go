package migrations

import (
	"context"
	"database/sql"

	"github.com/pressly/goose/v3"
)

func init() {
	goose.AddNamedMigrationContext("202611180001_add_jav_idol_cover_crop_top.go", addJavIdolCoverCropTop, irreversibleMigration)
}

// addJavIdolCoverCropTop stores the vertical anchor of an actor's cover crop so
// tall covers can be framed by hand instead of being cut automatically.
func addJavIdolCoverCropTop(ctx context.Context, tx *sql.Tx) error {
	return addColumnIfMissing(ctx, tx, "jav_idol", "cover_crop_top", "real")
}
