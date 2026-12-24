package migrations

import (
	"context"
	"database/sql"

	"github.com/pressly/goose/v3"
)

func init() {
	goose.AddNamedMigrationContext("202612240002_add_jav_watch_session.go", addJavWatchSession, irreversibleMigration)
}

func addJavWatchSession(ctx context.Context, tx *sql.Tx) error {
	return execStatements(ctx, tx,
		`CREATE TABLE IF NOT EXISTS jav_watch_session (
			id integer PRIMARY KEY AUTOINCREMENT,
			jav_id integer NOT NULL,
			video_id integer NOT NULL DEFAULT 0,
			watched_on date NOT NULL,
			started_at datetime NOT NULL,
			ended_at datetime NOT NULL,
			duration_ms integer NOT NULL DEFAULT 0,
			created_at datetime,
			updated_at datetime
		)`,
		`CREATE INDEX IF NOT EXISTS idx_jav_watch_session_day ON jav_watch_session (watched_on, jav_id, started_at)`,
		`CREATE INDEX IF NOT EXISTS idx_jav_watch_session_jav ON jav_watch_session (jav_id, started_at)`,
	)
}
