package db

import (
	"context"
	"database/sql"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"time"
)

// PeachPlayItem is one recent playback entry from the Peach ledger (ledger.db).
type PeachPlayItem struct {
	ID            int64   `json:"id"`
	Code          string  `json:"code"`
	Name          string  `json:"name"`
	Creator       string  `json:"creator"`
	PlaySeconds   float64 `json:"play_seconds"`
	Duration      float64 `json:"duration"`
	MaxReached    float64 `json:"max_reached"`
	PlayCount     int64   `json:"play_count"`
	LastPlayedISO string  `json:"last_played_at"`
}

// PeachPlayStats aggregates the play-time numbers recorded by the local Peach
// container, using the exact same ledger sum as Peach's own consumption stats.
type PeachActivityHour struct {
	Weekday int `json:"weekday"`
	Hour    int `json:"hour"`
	Count   int `json:"count"`
}

type PeachPlayStats struct {
	OK                 bool                `json:"ok"`
	Error              string              `json:"error,omitempty"`
	PeachHealthy       bool                `json:"peach_healthy"`
	PlaySeconds        float64             `json:"play_seconds"`
	LibraryPlaySeconds float64             `json:"library_play_seconds"`
	OnlinePlaySeconds  float64             `json:"online_play_seconds"`
	LibraryPlayedItems int64               `json:"library_played_items"`
	PlayCountTotal     int64               `json:"play_count_total"`
	LastPlayedAt       string              `json:"last_played_at,omitempty"`
	LedgerUpdatedAt    string              `json:"ledger_updated_at"`
	FetchedAt          string              `json:"fetched_at"`
	Items              []PeachPlayItem     `json:"items"`
	ActivityHours      []PeachActivityHour `json:"activity_hours"`
	ActivityTimezone   string              `json:"activity_timezone"`
}

var (
	peachStatsCacheMu  sync.Mutex
	peachStatsCache    *PeachPlayStats
	peachStatsCachedAt time.Time
)

func resolvePeachLedgerPath() (string, error) {
	if custom := os.Getenv("PEACH_LEDGER_DB"); custom != "" {
		return custom, nil
	}
	for _, candidate := range []string{
		"/host/volume1/@docker/volumes/peach-data/_data/database/ledger.db",
		"/volume1/@docker/volumes/peach-data/_data/database/ledger.db",
	} {
		if info, err := os.Stat(candidate); err == nil && !info.IsDir() {
			return candidate, nil
		}
	}
	return "", fmt.Errorf("peach ledger.db not found")
}

func checkPeachHealthy(ctx context.Context) bool {
	healthURL := os.Getenv("PEACH_HEALTH_URL")
	if healthURL == "" {
		healthURL = "http://192.168.66.88:8900/healthz"
	}
	// Never route the LAN health probe through HTTP_PROXY.
	transport := &http.Transport{Proxy: nil}
	client := &http.Client{Transport: transport, Timeout: 1500 * time.Millisecond}
	defer transport.CloseIdleConnections()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, healthURL, nil)
	if err != nil {
		return false
	}
	resp, err := client.Do(req)
	if err != nil {
		return false
	}
	defer resp.Body.Close()
	return resp.StatusCode == http.StatusOK
}

// LoadPeachPlayStats returns cached (8s) stats read directly from Peach's
// SQLite ledger in read-only mode; Peach itself does not need to be reachable
// for ledger reads to succeed.
func LoadPeachPlayStats(ctx context.Context, fresh bool) *PeachPlayStats {
	peachStatsCacheMu.Lock()
	defer peachStatsCacheMu.Unlock()
	if !fresh && peachStatsCache != nil && time.Since(peachStatsCachedAt) < 8*time.Second {
		return peachStatsCache
	}
	out := &PeachPlayStats{Items: []PeachPlayItem{}}
	path, err := resolvePeachLedgerPath()
	if err != nil {
		out.Error = err.Error()
	} else {
		qctx, cancel := context.WithTimeout(ctx, 4*time.Second)
		stats, rerr := readPeachLedger(qctx, path)
		cancel()
		if rerr != nil {
			out.Error = rerr.Error()
		} else {
			out = stats
		}
	}
	hctx, hcancel := context.WithTimeout(ctx, 1600*time.Millisecond)
	out.PeachHealthy = checkPeachHealthy(hctx)
	hcancel()
	now := time.Now().In(watchZone)
	out.FetchedAt = now.Format(time.RFC3339)
	peachStatsCache = out
	peachStatsCachedAt = time.Now()
	return out
}

func readPeachLedger(ctx context.Context, path string) (*PeachPlayStats, error) {
	// Open strictly read-only with a single connection; WAL concurrent reads
	// are safe while Peach writes, and we never issue write statements.
	db, err := sql.Open(registerSQLiteFunctions(), "file:"+filepath.ToSlash(path)+"?mode=ro")
	if err != nil {
		return nil, err
	}
	defer db.Close()
	db.SetMaxOpenConns(1)

	out := &PeachPlayStats{OK: false, Items: []PeachPlayItem{}}
	if err := db.QueryRowContext(ctx, `SELECT COALESCE(SUM(play_seconds),0) FROM asset`).Scan(&out.LibraryPlaySeconds); err != nil {
		return nil, fmt.Errorf("sum asset.play_seconds: %w", err)
	}
	_ = db.QueryRowContext(ctx, `SELECT COALESCE(SUM(play_count),0) FROM asset`).Scan(&out.PlayCountTotal)
	_ = db.QueryRowContext(ctx, `SELECT COUNT(*) FROM asset WHERE COALESCE(play_seconds,0) > 0`).Scan(&out.LibraryPlayedItems)

	var hasFollow int
	_ = db.QueryRowContext(ctx, `SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='follow_playback'`).Scan(&hasFollow)
	if hasFollow > 0 {
		_ = db.QueryRowContext(ctx, `SELECT COALESCE(SUM(play_seconds),0) FROM follow_playback`).Scan(&out.OnlinePlaySeconds)
	}
	out.PlaySeconds = out.LibraryPlaySeconds + out.OnlinePlaySeconds

	var maxAssetTS, maxFollowTS sql.NullFloat64
	_ = db.QueryRowContext(ctx, `SELECT MAX(CAST(last_played AS REAL)) FROM asset WHERE last_played IS NOT NULL`).Scan(&maxAssetTS)
	if hasFollow > 0 {
		_ = db.QueryRowContext(ctx, `SELECT MAX(CAST(last_played AS REAL)) FROM follow_playback WHERE last_played IS NOT NULL`).Scan(&maxFollowTS)
	}
	maxTS := 0.0
	if maxAssetTS.Valid && maxAssetTS.Float64 > maxTS {
		maxTS = maxAssetTS.Float64
	}
	if maxFollowTS.Valid && maxFollowTS.Float64 > maxTS {
		maxTS = maxFollowTS.Float64
	}
	if maxTS > 0 {
		sec := int64(maxTS)
		nsec := int64((maxTS - float64(sec)) * float64(time.Second))
		out.LastPlayedAt = time.Unix(sec, nsec).In(watchZone).Format(time.RFC3339)
	}

	rows, err := db.QueryContext(ctx, `
		SELECT id, COALESCE(code,''), COALESCE(name,''), COALESCE(creator,''),
		       COALESCE(play_seconds,0), COALESCE(duration,0), COALESCE(max_reached,0),
		       COALESCE(play_count,0), COALESCE(CAST(last_played AS REAL),0)
		FROM asset
		WHERE last_played IS NOT NULL AND CAST(last_played AS REAL) > 0
		ORDER BY CAST(last_played AS REAL) DESC
		LIMIT 8`)
	if err != nil {
		return nil, fmt.Errorf("query recent peach items: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var it PeachPlayItem
		var ts float64
		if err := rows.Scan(&it.ID, &it.Code, &it.Name, &it.Creator, &it.PlaySeconds, &it.Duration, &it.MaxReached, &it.PlayCount, &ts); err != nil {
			return nil, err
		}
		if ts > 0 {
			sec := int64(ts)
			nsec := int64((ts - float64(sec)) * float64(time.Second))
			it.LastPlayedISO = time.Unix(sec, nsec).In(watchZone).Format(time.RFC3339)
		}
		out.Items = append(out.Items, it)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	// Replicate Peach's _play_activity: each work's LAST playback timestamp lands
	// in one (weekday, hour) slot in Peach's local timezone (Peach container runs UTC).
	var matrix [7][24]int
	addStamp := func(ts float64) {
		if ts <= 0 {
			return
		}
		sec := int64(ts)
		nsec := int64((ts - float64(sec)) * float64(time.Second))
		tm := time.Unix(sec, nsec).In(time.UTC)
		wd := (int(tm.Weekday()) + 6) % 7 // Python weekday(): Mon=0 .. Sun=6
		matrix[wd][tm.Hour()]++
	}
	scanStamps := func(query string) {
		rows, qerr := db.QueryContext(ctx, query)
		if qerr != nil {
			return
		}
		defer rows.Close()
		for rows.Next() {
			var ts sql.NullFloat64
			if rows.Scan(&ts) == nil && ts.Valid {
				addStamp(ts.Float64)
			}
		}
	}
	scanStamps(`SELECT CAST(last_played AS REAL) FROM asset WHERE last_played IS NOT NULL`)
	if hasFollow > 0 {
		scanStamps(`SELECT CAST(last_played AS REAL) FROM follow_playback WHERE last_played IS NOT NULL`)
	}
	out.ActivityHours = []PeachActivityHour{}
	for w := 0; w < 7; w++ {
		for h := 0; h < 24; h++ {
			if matrix[w][h] > 0 {
				out.ActivityHours = append(out.ActivityHours, PeachActivityHour{Weekday: w, Hour: h, Count: matrix[w][h]})
			}
		}
	}
	out.ActivityTimezone = "UTC+00:00"

	// Ledger freshness: prefer -wal mtime when non-zero size, else main db mtime.
	var newestMod time.Time
	for _, p := range []string{path, path + "-wal"} {
		if info, err := os.Stat(p); err == nil && info.ModTime().After(newestMod) {
			newestMod = info.ModTime()
		}
	}
	if !newestMod.IsZero() {
		out.LedgerUpdatedAt = newestMod.In(watchZone).Format(time.RFC3339)
	}
	out.OK = true
	return out, nil
}
