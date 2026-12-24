package db

import (
	"context"
	"errors"
	"time"

	"javboss/internal/models"
)

// JavWatchDay is one day of aggregated watch time.
type JavWatchDay struct {
	Date    string `json:"date"`
	Seconds int64  `json:"seconds"`
	Titles  int64  `json:"titles"`
}

// JavWatchEntry is one title watched on a given day.
type JavWatchEntry struct {
	JavID     int64                  `json:"jav_id"`
	Code      string                 `json:"code"`
	Title     string                 `json:"title"`
	ZhTitle   string                 `json:"zh_title"`
	Seconds   int64                  `json:"seconds"`
	Actors    []string               `json:"actors"`
	ActorRefs []JavWatchRankingActor `json:"actor_refs"`
	// FavoriteRating drives the blacklist strike-through on the code: only a
	// one-star title gets its code crossed out, never an unrated one.
	FavoriteRating float64 `json:"favorite_rating"`
	// Segments lists the exact time ranges watched on this day (empty when
	// watching happened before segment recording was enabled).
	Segments []JavWatchSegmentSummary `json:"segments"`
}

// JavWatchRankingActor links a credited actress name to her idol id, so the
// ranking can show the same hover card the actress ranking uses.
type JavWatchRankingActor struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
}

// JavWatchRankingEntry is one row of the all-time watch time ranking.
type JavWatchRankingEntry struct {
	JavID     int64                  `json:"jav_id"`
	Code      string                 `json:"code"`
	Title     string                 `json:"title"`
	ZhTitle   string                 `json:"zh_title"`
	Seconds   int64                  `json:"seconds"`
	Actors    []string               `json:"actors"`
	ActorRefs []JavWatchRankingActor `json:"actor_refs"`
	// Same rule as the day list: only one-star titles strike the code.
	FavoriteRating float64 `json:"favorite_rating"`
}

// JavIdolWatchRankingEntry is one actress row of the all-time watch time ranking.
type JavIdolWatchRankingEntry struct {
	IdolID  int64  `json:"idol_id"`
	Name    string `json:"name"`
	Seconds int64  `json:"seconds"`
	Titles  int64  `json:"titles"`
}

// watchDateKey is the storage form of jav_watch_log.watched_on.
// watchZone is the user's local day boundary. The server runs in UTC, so
// bucketing by time.Local would file late-evening viewing under the previous
// day. Watch history is always aggregated in China standard time.
var watchZone = time.FixedZone("CST", 8*60*60)

func watchDateKey(value time.Time) string {
	return value.In(watchZone).Format("2006-01-02")
}

// dayAfterKey is the exclusive upper bound for a comparison against
// jav_watch_log.watched_on, which is stored as a plain "YYYY-MM-DD" string.
func dayAfterKey(key string) string {
	value, err := time.Parse("2006-01-02", key)
	if err != nil {
		return key
	}
	return value.AddDate(0, 0, 1).Format("2006-01-02")
}

// RecordJavWatchTime adds elapsed playback time to today's bucket for one title.
// Sub-second deltas are ignored because playback reports every few seconds.
func (store *Store) RecordJavWatchTime(ctx context.Context, javID, deltaMS int64) error {
	if javID <= 0 || deltaMS <= 0 {
		return nil
	}
	seconds := deltaMS / 1000
	if seconds <= 0 {
		return nil
	}
	now := time.Now()
	err := store.conn.WithContext(ctx).Exec(
		`INSERT INTO jav_watch_log (jav_id, watched_on, seconds, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?)
		 ON CONFLICT(watched_on, jav_id) DO UPDATE SET
		   seconds = seconds + excluded.seconds,
		   updated_at = excluded.updated_at`,
		javID, watchDateKey(now), seconds, now, now,
	).Error
	if err != nil {
		return errors.New("record jav watch time: " + err.Error())
	}
	return nil
}

// JavWatchTrend returns per-day totals for the last n days, oldest first.
func (store *Store) JavWatchTrend(ctx context.Context, days int) ([]JavWatchDay, error) {
	if days > 3650 {
		days = 3650
	}
	if days <= 0 {
		// 0 means "everything recorded so far".
		return store.watchDaysBetween(ctx, "0000-00-00", watchDateKey(time.Now().AddDate(0, 0, 1)))
	}
	start := time.Now().AddDate(0, 0, -(days - 1))
	return store.watchDaysBetween(ctx, watchDateKey(start), watchDateKey(time.Now().AddDate(0, 0, 1)))
}

// JavWatchCalendar returns per-day totals for one calendar month.
func (store *Store) JavWatchCalendar(ctx context.Context, year, month int) ([]JavWatchDay, error) {
	if year < 2000 || year > 2100 || month < 0 || month > 12 {
		return nil, errors.New("invalid month")
	}
	// month 0 means the whole year, which the activity heatmap needs.
	if month == 0 {
		first := time.Date(year, time.January, 1, 0, 0, 0, 0, time.Local)
		return store.watchDaysBetweenYear(ctx, watchDateKey(first), watchDateKey(first.AddDate(1, 0, 0)))
	}
	first := time.Date(year, time.Month(month), 1, 0, 0, 0, 0, time.Local)
	next := first.AddDate(0, 1, 0)
	return store.watchDaysBetween(ctx, watchDateKey(first), watchDateKey(next))
}

func (store *Store) watchDaysBetweenYear(ctx context.Context, from, to string) ([]JavWatchDay, error) {
	return store.watchDaysBetween(ctx, from, to)
}

func (store *Store) watchDaysBetween(ctx context.Context, from, to string) ([]JavWatchDay, error) {
	var rows []struct {
		DayKey  string `gorm:"column:day_key"`
		Seconds int64  `gorm:"column:seconds"`
		Titles  int64  `gorm:"column:titles"`
	}
	if err := store.conn.WithContext(ctx).
		Table("jav_watch_log").
		Select("watched_on AS day_key, SUM(seconds) AS seconds, COUNT(DISTINCT jav_id) AS titles").
		Where("watched_on >= ? AND watched_on < ?", from, to).
		Group("watched_on").
		Order("watched_on").
		Scan(&rows).Error; err != nil {
		return nil, err
	}
	out := make([]JavWatchDay, 0, len(rows))
	for _, row := range rows {
		out = append(out, JavWatchDay{Date: row.DayKey, Seconds: row.Seconds, Titles: row.Titles})
	}
	return out, nil
}

// JavWatchDayTotals returns real per-day watch time between two CST dates
// (inclusive). The history page needs it because its rows are one-per-title
// aggregates: summing those per "last watched day" charges every title's whole
// lifetime to its latest day instead of the days the time actually happened.
func (store *Store) JavWatchDayTotals(ctx context.Context, from, to string) ([]JavWatchDay, error) {
	if len(from) != 10 || len(to) != 10 {
		return nil, errors.New("invalid date range")
	}
	if from > to {
		from, to = to, from
	}
	return store.watchDaysBetween(ctx, from, dayAfterKey(to))
}

// JavWatchDayDetail lists the titles watched on one day, longest first.
func (store *Store) JavWatchDayDetail(ctx context.Context, date string) ([]JavWatchEntry, error) {
	if len(date) != 10 {
		return nil, errors.New("invalid date")
	}
	var rows []JavWatchEntry
	if err := store.conn.WithContext(ctx).
		Table("jav_watch_log l").
		Select("l.jav_id, COALESCE(j.code, '') AS code, COALESCE(j.title, '') AS title, COALESCE(j.zh_title, '') AS zh_title, l.seconds, j.favorite_rating").
		Joins("JOIN jav j ON j.id = l.jav_id").
		Where("l.watched_on = ? AND l.seconds > 0", date).
		Order("l.seconds DESC").
		Scan(&rows).Error; err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return rows, nil
	}
	// Attach actresses so the day list can flag blacklisted casts like the cards do.
	ids := make([]int64, 0, len(rows))
	for _, row := range rows {
		ids = append(ids, row.JavID)
	}
	segmentsByJav, segErr := store.JavWatchSegmentsForDay(ctx, date, ids)
	if segErr == nil {
		for i := range rows {
			segments := segmentsByJav[rows[i].JavID]
			if segments == nil {
				segments = []JavWatchSegmentSummary{}
			}
			rows[i].Segments = segments
		}
	} else {
		for i := range rows {
			rows[i].Segments = []JavWatchSegmentSummary{}
		}
	}
	var cast []struct {
		JavID int64  `gorm:"column:jav_id"`
		ID    int64  `gorm:"column:idol_id"`
		Name  string `gorm:"column:name"`
	}
	if err := store.conn.WithContext(ctx).
		Table("jav_idol_map m").
		Select("m.jav_id, i.id AS idol_id, i.name").
		Joins("JOIN jav_idol i ON i.id = m.jav_idol_id").
		Where("m.jav_id IN ? AND i.gender = ?", ids, models.ActorGenderFemale).
		Order("i.name ASC").
		Scan(&cast).Error; err != nil {
		return nil, err
	}
	byJav := make(map[int64][]string, len(rows))
	refsByJav := make(map[int64][]JavWatchRankingActor, len(rows))
	for _, row := range cast {
		if len(byJav[row.JavID]) >= 3 {
			continue
		}
		byJav[row.JavID] = append(byJav[row.JavID], row.Name)
		refsByJav[row.JavID] = append(refsByJav[row.JavID], JavWatchRankingActor{ID: row.ID, Name: row.Name})
	}
	for i := range rows {
		rows[i].Actors = byJav[rows[i].JavID]
		rows[i].ActorRefs = refsByJav[rows[i].JavID]
	}
	return rows, nil
}

// JavWatchRanking lists titles by their all-time watch time, longest first. It
// reads jav.watched_ms (the historical total) rather than the daily log, so the
// ranking stays complete for viewing that predates that log.
func (store *Store) JavWatchRanking(ctx context.Context, limit int) ([]JavWatchRankingEntry, error) {
	if limit <= 0 || limit > 2000 {
		limit = 500
	}
	var rows []JavWatchRankingEntry
	err := store.conn.WithContext(ctx).
		Model(&models.Jav{}).
		Select("id AS jav_id, code, COALESCE(title, '') AS title, COALESCE(zh_title, '') AS zh_title, CAST(watched_ms / 1000 AS INTEGER) AS seconds, favorite_rating").
		Where("watched_ms > 0 AND (favorite_rating IS NULL OR favorite_rating > 1)").
		Order("watched_ms DESC, id ASC").
		Limit(limit).
		Scan(&rows).Error
	if err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return rows, nil
	}
	// Attach the actresses so the ranking reads like the cards do.
	ids := make([]int64, 0, len(rows))
	for _, row := range rows {
		ids = append(ids, row.JavID)
	}
	var cast []struct {
		JavID int64  `gorm:"column:jav_id"`
		ID    int64  `gorm:"column:idol_id"`
		Name  string `gorm:"column:name"`
	}
	if err := store.conn.WithContext(ctx).
		Table("jav_idol_map m").
		Select("m.jav_id, i.id AS idol_id, i.name").
		Joins("JOIN jav_idol i ON i.id = m.jav_idol_id").
		Where("m.jav_id IN ? AND i.gender = ?", ids, models.ActorGenderFemale).
		Order("i.name ASC").
		Scan(&cast).Error; err != nil {
		return nil, err
	}
	byJav := make(map[int64][]string, len(rows))
	refsByJav := make(map[int64][]JavWatchRankingActor, len(rows))
	for _, row := range cast {
		if len(byJav[row.JavID]) >= 3 {
			continue
		}
		byJav[row.JavID] = append(byJav[row.JavID], row.Name)
		refsByJav[row.JavID] = append(refsByJav[row.JavID], JavWatchRankingActor{ID: row.ID, Name: row.Name})
	}
	for i := range rows {
		rows[i].Actors = byJav[rows[i].JavID]
		rows[i].ActorRefs = refsByJav[rows[i].JavID]
	}
	return rows, nil
}

// JavIdolWatchRanking lists actresses by the total time spent on their titles,
// longest first. It attributes a title's full watch time to each credited
// actress, with the same favorite_rating filter as the title ranking.
func (store *Store) JavIdolWatchRanking(ctx context.Context, limit int) ([]JavIdolWatchRankingEntry, error) {
	if limit <= 0 || limit > 2000 {
		limit = 500
	}
	var rows []JavIdolWatchRankingEntry
	err := store.conn.WithContext(ctx).
		Table("jav_idol_map m").
		Select("i.id AS idol_id, i.name, COUNT(DISTINCT j.id) AS titles, CAST(SUM(j.watched_ms) / 1000 AS INTEGER) AS seconds").
		Joins("JOIN jav j ON j.id = m.jav_id").
		Joins("JOIN jav_idol i ON i.id = m.jav_idol_id").
		Joins("JOIN (SELECT mm.jav_id AS jav_id, COUNT(*) AS female_count FROM jav_idol_map mm JOIN jav_idol ii ON ii.id = mm.jav_idol_id WHERE ii.gender = ? GROUP BY mm.jav_id) cast_counts ON cast_counts.jav_id = j.id", models.ActorGenderFemale).
		Where("j.watched_ms > 0 AND (j.favorite_rating IS NULL OR j.favorite_rating > 1) AND i.gender = ?", models.ActorGenderFemale).
		Group("i.id, i.name").
		// A one-off appearance credited alongside other actresses is not "her"
		// ranking entry, so it is dropped; solo works always count.
		Having("COUNT(DISTINCT j.id) > 1 OR MAX(cast_counts.female_count) = 1").
		Order("seconds DESC, i.id ASC").
		Limit(limit).
		Scan(&rows).Error
	if err != nil {
		return nil, err
	}
	return rows, nil
}
