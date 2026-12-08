package db

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"javboss/internal/common/logging"
	"javboss/internal/models"

	"gorm.io/gorm"
)

// JavIdolProfileInput is a scraped actress profile ready to be persisted.
type JavIdolProfileInput struct {
	Name         string
	JapaneseName string
	RomanName    string
	ChineseName  string
	HeightCM     int
	Bust         int
	Waist        int
	Hips         int
	Cup          int
	// BirthDate is a Unix timestamp in seconds, zero when unknown.
	BirthDate int64
	// DebutYear / RetireYear come from the profile's AV出演期間 line; 0 means the
	// source did not state it.
	DebutYear  int
	RetireYear int
	Aliases    []string
	// ProfileURL is kept for logging only; it is not stored on the idol row.
	ProfileURL string
}

// JavIdolFillInput selects the idol to fill and how aggressively to write.
type JavIdolFillInput struct {
	// IdolID targets an existing idol. Zero falls back to a name/alias match.
	IdolID int64
	// JavID links the filled idol to that work when it is not linked yet.
	JavID int64
	// Overwrite replaces fields that already hold a value.
	Overwrite bool
	Profile   JavIdolProfileInput
}

// FillJavIdolFromProfile writes a scraped profile onto an idol and optionally
// links that idol to a work. The idol is matched by id first and by name or alias
// second, so filling never creates a duplicate row for a known actress. Without
// Overwrite only the fields that are still empty are written.
func (store *Store) FillJavIdolFromProfile(ctx context.Context, input JavIdolFillInput) (*models.JavIdol, []string, error) {
	displayName := strings.TrimSpace(input.Profile.JapaneseName)
	if displayName == "" {
		displayName = strings.TrimSpace(input.Profile.Name)
	}
	if displayName == "" {
		return nil, nil, errors.New("actress name is required")
	}

	var idol models.JavIdol
	filled := make([]string, 0, 8)
	err := store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		targetID := input.IdolID
		if targetID > 0 {
			if err := tx.Where("id = ?", targetID).First(&idol).Error; err != nil {
				return fmt.Errorf("find jav idol: %w", err)
			}
			if idol.Gender != models.ActorGenderFemale {
				return fmt.Errorf("actor %d is not a female actor", targetID)
			}
		} else {
			created, err := findOrCreateJavIdolByNameOrAliasWithGenderTx(tx, displayName, models.ActorGenderFemale)
			if err != nil {
				return fmt.Errorf("resolve jav idol %q: %w", displayName, err)
			}
			idol = created
			targetID = created.ID
		}

		updates := make(map[string]any, 8)
		applyText := func(column, current, next string) {
			next = strings.TrimSpace(next)
			if next == "" || current == next {
				return
			}
			if strings.TrimSpace(current) != "" && !input.Overwrite {
				return
			}
			updates[column] = next
			filled = append(filled, column)
		}
		applyNumber := func(column string, current *int, next int) {
			if next <= 0 {
				return
			}
			if current != nil {
				if *current == next {
					return
				}
				if *current > 0 && !input.Overwrite {
					return
				}
			}
			value := next
			updates[column] = &value
			filled = append(filled, column)
		}

		applyText("japanese_name", idol.JapaneseName, input.Profile.JapaneseName)
		applyText("roman_name", idol.RomanName, input.Profile.RomanName)
		applyText("chinese_name", idol.ChineseName, input.Profile.ChineseName)
		applyNumber("height_cm", idol.HeightCM, input.Profile.HeightCM)
		applyNumber("bust", idol.Bust, input.Profile.Bust)
		applyNumber("waist", idol.Waist, input.Profile.Waist)
		applyNumber("hips", idol.Hips, input.Profile.Hips)
		applyNumber("cup", idol.Cup, input.Profile.Cup)
		applyNumber("debut_year", idol.DebutYear, input.Profile.DebutYear)
		// The retire year can appear later (a profile written while she was
		// still active gains an end year), so a newer value wins without
		// needing the overwrite flag.
		if input.Profile.RetireYear > 0 && !retireContradictsLibrary(store.conn.WithContext(ctx), idol.ID, input.Profile.RetireYear) && (idol.RetireYear == nil || *idol.RetireYear != input.Profile.RetireYear) {
			value := input.Profile.RetireYear
			updates["retire_year"] = &value
			filled = append(filled, "retire_year")
		}
		if input.Profile.DebutYear > 0 || input.Profile.RetireYear > 0 {
			checked := time.Now().UTC()
			updates["career_checked_at"] = checked
		}
		if input.Profile.BirthDate > 0 {
			next := time.Unix(input.Profile.BirthDate, 0).UTC()
			empty := idol.BirthDate == nil || idol.BirthDate.IsZero()
			if empty || (input.Overwrite && !idol.BirthDate.Equal(next)) {
				updates["birth_date"] = next
				filled = append(filled, "birth_date")
			}
		}

		if len(updates) > 0 {
			if err := tx.Model(&models.JavIdol{}).Where("id = ?", targetID).Updates(updates).Error; err != nil {
				return fmt.Errorf("update jav idol profile: %w", err)
			}
		}

		if len(input.Profile.Aliases) > 0 {
			var existing []models.JavIdolAlias
			if err := tx.Where("jav_idol_id = ?", targetID).Find(&existing).Error; err != nil {
				return fmt.Errorf("load jav idol aliases: %w", err)
			}
			names := make([]string, 0, len(existing)+len(input.Profile.Aliases))
			for _, item := range existing {
				names = append(names, item.Alias)
			}
			names = append(names, input.Profile.Aliases...)
			aliases := normalizeJavIdolAliases(names, idol.Name)
			if len(aliases) > len(existing) {
				// A conflicting alias is not worth failing the profile fill for; the
				// measurements are already written at this point.
				if err := validateJavIdolAliasesTx(tx, targetID, idol.Gender, aliases); err != nil {
					logging.Info("fill jav idol aliases skipped id=%d: %v", targetID, err)
				} else if err := replaceJavIdolAliasesTx(tx, targetID, aliases); err != nil {
					return err
				}
			}
		}

		if input.JavID > 0 {
			var linked int64
			if err := tx.Model(&models.JavIdolMap{}).
				Where("jav_id = ? AND jav_idol_id = ?", input.JavID, targetID).
				Count(&linked).Error; err != nil {
				return fmt.Errorf("check jav idol link: %w", err)
			}
			if linked == 0 {
				link := models.JavIdolMap{JavID: input.JavID, JavIdolID: targetID}
				if err := tx.Create(&link).Error; err != nil {
					return fmt.Errorf("link jav idol: %w", err)
				}
			}
		}
		return nil
	})
	if err != nil {
		return nil, nil, err
	}

	if err := store.conn.WithContext(ctx).Where("id = ?", idol.ID).First(&idol).Error; err != nil {
		return nil, nil, fmt.Errorf("reload jav idol: %w", err)
	}
	return &idol, filled, nil
}

// UpdateJavIdolCareer writes just the AV出演期間 years and stamps the check
// time, leaving every other column untouched.
func (store *Store) UpdateJavIdolCareer(ctx context.Context, idolID int64, debut, retire *int) error {
	return store.UpdateJavIdolScrapedFields(ctx, idolID, JavIdolScrapedFields{DebutYear: debut, RetireYear: retire})
}

// JavIdolScrapedFields carries the values a scraper could read for one actress.
// Nil means "not found, leave the stored value alone".
type JavIdolScrapedFields struct {
	DebutYear  *int
	RetireYear *int
	BirthDate  *time.Time
	HeightCM   *int
	Bust       *int
	Waist      *int
	Hips       *int
	Cup        *int
}

// UpdateJavIdolScrapedFields writes whatever the scraper found, leaving the
// rest untouched, and stamps the check time.
func (store *Store) UpdateJavIdolScrapedFields(ctx context.Context, idolID int64, fields JavIdolScrapedFields) error {
	updates := map[string]any{"career_checked_at": time.Now()}
	debut, retire := fields.DebutYear, fields.RetireYear

	// Only fill blanks: a value the user typed or curated stays put.
	var current models.JavIdol
	store.conn.WithContext(ctx).Select("birth_date", "height_cm", "bust", "waist", "hips", "cup").
		Where("id = ?", idolID).First(&current)
	if fields.BirthDate != nil && current.BirthDate == nil {
		updates["birth_date"] = *fields.BirthDate
	}
	for column, value := range map[string]*int{
		"height_cm": fields.HeightCM,
		"bust":      fields.Bust,
		"waist":     fields.Waist,
		"hips":      fields.Hips,
		"cup":       fields.Cup,
	} {
		if value == nil || *value <= 0 {
			continue
		}
		switch column {
		case "height_cm":
			if current.HeightCM == nil {
				updates[column] = *value
			}
		case "bust":
			if current.Bust == nil {
				updates[column] = *value
			}
		case "waist":
			if current.Waist == nil {
				updates[column] = *value
			}
		case "hips":
			if current.Hips == nil {
				updates[column] = *value
			}
		case "cup":
			if current.Cup == nil {
				updates[column] = *value
			}
		}
	}
	if debut != nil && *debut > 0 {
		updates["debut_year"] = *debut
	}
	if retire != nil && *retire > 0 {
		// A retirement later than her newest work in the library contradicts
		// itself: she was still releasing, so the profile's end year is stale.
		if !retireContradictsLibrary(store.conn.WithContext(ctx), idolID, *retire) {
			updates["retire_year"] = *retire
		}
	}
	if err := store.conn.WithContext(ctx).
		Model(&models.JavIdol{}).
		Where("id = ?", idolID).
		Updates(updates).Error; err != nil {
		return fmt.Errorf("update jav idol career: %w", err)
	}
	return nil
}

// retireContradictsLibrary reports whether the given retirement year is EARLIER
// than the newest release the library holds. That cannot be true for a retired
// actress — she was still releasing afterwards — so the profile's end year is
// stale and must not be stored. Solo works win when she has any, because a
// multi-cast title can be released long after she stopped.
func retireContradictsLibrary(tx *gorm.DB, idolID int64, retireYear int) bool {
	var newest []int64
	tx.Model(&models.Jav{}).
		Joins("JOIN jav_idol_map m ON m.jav_id = jav.id").
		Where("m.jav_idol_id = ? AND jav.release_unix > 0", idolID).
		Where("(SELECT COUNT(*) FROM jav_idol_map m2 WHERE m2.jav_id = jav.id) = 1").
		Select("MAX(jav.release_unix)").
		Limit(1).
		Pluck("MAX(jav.release_unix)", &newest)
	if len(newest) == 0 || newest[0] == 0 {
		newest = newest[:0]
		tx.Model(&models.Jav{}).
			Joins("JOIN jav_idol_map m ON m.jav_id = jav.id").
			Where("m.jav_idol_id = ? AND jav.release_unix > 0", idolID).
			Select("MAX(jav.release_unix)").
			Limit(1).
			Pluck("MAX(jav.release_unix)", &newest)
	}
	if len(newest) == 0 || newest[0] == 0 {
		return false
	}
	latestYear := time.Unix(newest[0], 0).In(time.FixedZone("CST", 8*3600)).Year()
	return retireYear < latestYear
}
