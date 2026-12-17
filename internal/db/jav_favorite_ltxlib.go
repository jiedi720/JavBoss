package db

import (
	"context"
	"fmt"
	"strings"
	"time"

	"javboss/internal/models"
)

// JavFavoriteLtxlibSyncRecord mirrors one row of jav_favorite_ltxlib_sync.
// ListID/EditKey are server-side secrets and must never be serialized to the UI.
type JavFavoriteLtxlibSyncRecord struct {
	EntityType  string `json:"entity_type"`
	GroupID     int64  `json:"group_id"`
	ListID      string `json:"-"`
	EditKey     string `json:"-"`
	Version     int    `json:"version"`
	State       string `json:"state"`
	RequestedAt int64  `json:"requested_at"`
	StartedAt   int64  `json:"started_at"`
	FinishedAt  int64  `json:"finished_at"`
	Total       int    `json:"total"`
	Matched     int    `json:"matched"`
	Action      string `json:"action"`
	Message     string `json:"message"`
	Error       string `json:"error"`
	UpdatedAt   int64  `json:"-"`
}

func isLtxlibFavoriteEntity(entityType string) bool {
	return entityType == JavFavoriteEntityJav || entityType == JavFavoriteEntityIdol
}

// GetJavFavoriteLtxlibSync returns the sync row for a favorite group, or nil
// when it has never been synced.
func (store *Store) GetJavFavoriteLtxlibSync(ctx context.Context, entityType string, groupID int64) (*JavFavoriteLtxlibSyncRecord, error) {
	if groupID < 0 {
		return nil, fmt.Errorf("favorite group id must be non-negative")
	}
	var rec JavFavoriteLtxlibSyncRecord
	res := store.conn.WithContext(ctx).
		Table("jav_favorite_ltxlib_sync").
		Where("entity_type = ? AND group_id = ?", entityType, groupID).
		Limit(1).
		Scan(&rec)
	if res.Error != nil {
		return nil, fmt.Errorf("get jav favorite ltxlib sync: %w", res.Error)
	}
	if res.RowsAffected == 0 || rec.EntityType == "" {
		return nil, nil
	}
	if rec.State == "" {
		rec.State = "idle"
	}
	return &rec, nil
}

// SaveJavFavoriteLtxlibSync upserts the full record.
func (store *Store) SaveJavFavoriteLtxlibSync(ctx context.Context, rec *JavFavoriteLtxlibSyncRecord) error {
	if rec == nil {
		return fmt.Errorf("nil ltxlib sync record")
	}
	if rec.State == "" {
		rec.State = "idle"
	}
	now := time.Now().Unix()
	if rec.UpdatedAt == 0 {
		rec.UpdatedAt = now
	}
	return store.conn.WithContext(ctx).Exec(`
		INSERT INTO jav_favorite_ltxlib_sync
			(entity_type, group_id, list_id, edit_key, version, state,
			 requested_at, started_at, finished_at, total, matched, action, message, error, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(entity_type, group_id) DO UPDATE SET
			list_id = excluded.list_id,
			edit_key = excluded.edit_key,
			version = excluded.version,
			state = excluded.state,
			requested_at = excluded.requested_at,
			started_at = excluded.started_at,
			finished_at = excluded.finished_at,
			total = excluded.total,
			matched = excluded.matched,
			action = excluded.action,
			message = excluded.message,
			error = excluded.error,
			updated_at = excluded.updated_at
	`, rec.EntityType, rec.GroupID, rec.ListID, rec.EditKey, rec.Version, rec.State,
		rec.RequestedAt, rec.StartedAt, rec.FinishedAt, rec.Total, rec.Matched,
		rec.Action, rec.Message, rec.Error, rec.UpdatedAt).Error
}

// DeleteJavFavoriteLtxlibSync removes the mapping/status row for a deleted group.
func (store *Store) DeleteJavFavoriteLtxlibSync(ctx context.Context, entityType string, groupID int64) error {
	return store.conn.WithContext(ctx).Exec(
		`DELETE FROM jav_favorite_ltxlib_sync WHERE entity_type = ? AND group_id = ?`,
		entityType, groupID,
	).Error
}

// GetJavFavoriteGroupLtxlibPayload returns the group name and all codes it
// represents for ltxlib. For a JAV group these are the favorited works; for an
// idol group they are the distinct works of the idols in that group.
func (store *Store) GetJavFavoriteGroupLtxlibPayload(ctx context.Context, entityType string, groupID int64) (string, []string, error) {
	entityType, err := normalizeJavFavoriteEntityType(entityType)
	if err != nil {
		return "", nil, err
	}
	if !isLtxlibFavoriteEntity(entityType) {
		return "", nil, fmt.Errorf("unsupported favorite entity type %q", entityType)
	}
	if groupID <= 0 {
		return "", nil, fmt.Errorf("favorite group id must be positive")
	}
	var group models.JavFavoriteGroup
	if err := store.conn.WithContext(ctx).
		Where("id = ? AND entity_type = ?", groupID, entityType).
		First(&group).Error; err != nil {
		return "", nil, err
	}

	var query string
	switch entityType {
	case JavFavoriteEntityJav:
		query = `SELECT j.code
			FROM jav_favorite_map m
			JOIN jav j ON j.id = m.entity_id
			WHERE m.jav_favorite_group_id = ? AND m.entity_type = 'jav'
			ORDER BY m.sort_order ASC, j.id ASC`
	case JavFavoriteEntityIdol:
		query = `SELECT j.code
			FROM jav_favorite_map m
			JOIN jav_idol_map jim ON jim.jav_idol_id = m.entity_id
			JOIN jav j ON j.id = jim.jav_id
			WHERE m.jav_favorite_group_id = ? AND m.entity_type = 'idol'
			ORDER BY m.sort_order ASC, j.release_unix DESC, j.id DESC`
	}
	rows, err := store.conn.WithContext(ctx).Raw(query, groupID).Rows()
	if err != nil {
		return "", nil, fmt.Errorf("load favorite group ltxlib codes: %w", err)
	}
	defer rows.Close()
	seen := map[string]struct{}{}
	codes := make([]string, 0)
	for rows.Next() {
		var code string
		if err := rows.Scan(&code); err != nil {
			return "", nil, fmt.Errorf("scan favorite group ltxlib code: %w", err)
		}
		code = strings.ToUpper(strings.TrimSpace(code))
		if code == "" {
			continue
		}
		if _, ok := seen[code]; ok {
			continue
		}
		seen[code] = struct{}{}
		codes = append(codes, code)
	}
	if err := rows.Err(); err != nil {
		return "", nil, fmt.Errorf("iterate favorite group ltxlib codes: %w", err)
	}
	return group.Name, codes, nil
}

// JavFavoriteIdolLtxlibEntry is one JavBoss favorited actress with all known
// aliases, used by the host sync to match ltxlib's actor names.
type JavFavoriteIdolLtxlibEntry struct {
	Name    string   `json:"name"`
	Aliases []string `json:"aliases,omitempty"`
}

// ListJavFavoriteIdolsForLtxlibSync returns all favorited actresses and their
// aliases. ltxlib has no actress lists; the global sync updates its actor
// favorites (stars) rather than creating a play list.
func (store *Store) ListJavFavoriteIdolsForLtxlibSync(ctx context.Context) ([]JavFavoriteIdolLtxlibEntry, error) {
	query := `SELECT ji.id, ji.name, COALESCE(a.alias, '')
		FROM jav_favorite_map m
		JOIN jav_idol ji ON ji.id = m.entity_id
		LEFT JOIN jav_idol_alias a ON a.jav_idol_id = ji.id
		WHERE m.entity_type = 'idol'
		GROUP BY ji.id, a.alias
		ORDER BY ji.name, a.id`
	rows, err := store.conn.WithContext(ctx).Raw(query).Rows()
	if err != nil {
		return nil, fmt.Errorf("load favorite idols for ltxlib: %w", err)
	}
	defer rows.Close()
	entries := make([]JavFavoriteIdolLtxlibEntry, 0)
	index := map[int64]int{}
	for rows.Next() {
		var id int64
		var name, alias string
		if err := rows.Scan(&id, &name, &alias); err != nil {
			return nil, fmt.Errorf("scan favorite idol for ltxlib: %w", err)
		}
		name = strings.TrimSpace(name)
		if name == "" {
			continue
		}
		idx, ok := index[id]
		if !ok {
			idx = len(entries)
			index[id] = idx
			entries = append(entries, JavFavoriteIdolLtxlibEntry{Name: name})
		}
		alias = strings.TrimSpace(alias)
		if alias != "" && alias != entries[idx].Name {
			entries[idx].Aliases = append(entries[idx].Aliases, alias)
		}
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate favorite idols for ltxlib: %w", err)
	}
	return entries, nil
}
