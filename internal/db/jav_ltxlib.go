package db

import (
	"context"
	"fmt"
	"strings"
	"time"

	"javboss/internal/models"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

const (
	// javLtxTagName ltxlib 收录标记标签。
	javLtxTagName = "LTX"
	// javWashGroupName 需要洗版的作品自动进入的收藏夹。
	javWashGroupName = "洗版"
	// javLtxlibStaleAfter 判「未收录」多久后重新查询，避免每次都把整库问一遍。
	javLtxlibStaleAfter = 14 * 24 * time.Hour
)

// JavLtxlibPending 是待查询 ltxlib 的作品。
type JavLtxlibPending struct {
	JavID int64  `json:"jav_id"`
	Code  string `json:"code"`
}

// JavLtxlibApplyResult 记录一次收录结果落库后做了什么。
type JavLtxlibApplyResult struct {
	Found      int   `json:"found"`
	Missing    int   `json:"missing"`
	Tagged     int   `json:"tagged"`
	Favorited  int   `json:"favorited"`
	TagID      int64 `json:"tag_id"`
	GroupID    int64 `json:"group_id"`
	GroupIsNew bool  `json:"group_is_new"`
}

// ListLtxlibPending 返回需要去 ltxlib 核对的作品：
// 非无码、没有「無修正流出」标签、没有 LTX 标签，且没有近期查过。
// 这条条件同时覆盖「有 VSR 没 LTX」和「VSR/LTX 都没有」两类。
func (store *Store) ListLtxlibPending(ctx context.Context, limit int) ([]JavLtxlibPending, error) {
	if limit <= 0 || limit > 2000 {
		limit = 800
	}
	cutoff := time.Now().Add(-javLtxlibStaleAfter)
	out := []JavLtxlibPending{}
	err := store.conn.WithContext(ctx).Raw(`
		SELECT j.id AS jav_id, j.code AS code
		FROM jav j
		WHERE COALESCE(j.is_uncensored, 0) = 0
		  AND j.code <> ''
		  AND NOT EXISTS (
			SELECT 1 FROM jav_tag_map m JOIN jav_tag t ON t.id = m.jav_tag_id
			WHERE m.jav_id = j.id AND t.name IN ('無修正流出', '无修正流出')
		  )
		  AND NOT EXISTS (
			SELECT 1 FROM jav_tag_map m JOIN jav_tag t ON t.id = m.jav_tag_id
			WHERE m.jav_id = j.id AND t.name = ?
		  )
		  AND NOT EXISTS (
			SELECT 1 FROM jav_ltxlib_code c
			WHERE c.code = j.code AND (c.in_library = 1 OR c.checked_at > ?)
		  )
		ORDER BY j.id DESC
		LIMIT ?`, javLtxTagName, cutoff, limit).Scan(&out).Error
	if err != nil {
		return nil, fmt.Errorf("list ltxlib pending: %w", err)
	}
	return out, nil
}

// RecordLtxlibCoverage 保存一轮 ltxlib 查询结果，并给收录的作品补 LTX 标签、
// 加进「洗版」收藏夹。
func (store *Store) RecordLtxlibCoverage(ctx context.Context, found, missing []string, addFavorite bool) (*JavLtxlibApplyResult, error) {
	result := &JavLtxlibApplyResult{}
	found = normalizeLtxlibCodes(found)
	missing = normalizeLtxlibCodes(missing)
	result.Found = len(found)
	result.Missing = len(missing)
	now := time.Now()

	if err := store.conn.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		rows := make([]models.JavLtxlibCode, 0, len(found)+len(missing))
		for _, code := range found {
			rows = append(rows, models.JavLtxlibCode{Code: code, InLibrary: true, CheckedAt: now, Source: "ltxlib-sync"})
		}
		for _, code := range missing {
			rows = append(rows, models.JavLtxlibCode{Code: code, InLibrary: false, CheckedAt: now, Source: "ltxlib-sync"})
		}
		if len(rows) > 0 {
			if err := tx.Clauses(clause.OnConflict{
				Columns:   []clause.Column{{Name: "code"}},
				DoUpdates: clause.AssignmentColumns([]string{"in_library", "checked_at", "source"}),
			}).CreateInBatches(&rows, 200).Error; err != nil {
				return fmt.Errorf("save ltxlib coverage: %w", err)
			}
		}
		return nil
	}); err != nil {
		return nil, err
	}

	if len(found) == 0 {
		return result, nil
	}

	javIDs := []int64{}
	if err := store.conn.WithContext(ctx).Model(&models.Jav{}).
		Where("code IN ?", found).
		Pluck("id", &javIDs).Error; err != nil {
		return nil, fmt.Errorf("find jav by ltxlib codes: %w", err)
	}
	if len(javIDs) == 0 {
		return result, nil
	}

	tag, err := store.ensureJavTagByName(ctx, javLtxTagName)
	if err != nil {
		return nil, err
	}
	result.TagID = tag.ID
	before, err := store.countJavTagMaps(ctx, tag.ID, javIDs)
	if err != nil {
		return nil, err
	}
	if err := store.AddJavTagToJavs(ctx, tag.ID, javIDs); err != nil {
		return nil, err
	}
	after, err := store.countJavTagMaps(ctx, tag.ID, javIDs)
	if err != nil {
		return nil, err
	}
	result.Tagged = int(after - before)
	if !addFavorite {
		// 日常核对只补标签；「洗版」收藏夹只收存量洗版那一轮。
		return result, nil
	}

	group, isNew, err := store.ensureJavFavoriteGroup(ctx, javWashGroupName)
	if err != nil {
		return nil, err
	}
	result.GroupID = group.ID
	result.GroupIsNew = isNew
	if _, err := store.AddJavsToFavoriteGroups(ctx, javIDs, []int64{group.ID}); err != nil {
		return nil, err
	}
	result.Favorited = len(javIDs)
	return result, nil
}

// ApplyLtxlibTagForJav 在单个作品入库时套用已知的 ltxlib 收录结果。
func (store *Store) ApplyLtxlibTagForJav(ctx context.Context, javID int64, code string) (bool, error) {
	code = strings.ToUpper(strings.TrimSpace(code))
	if javID <= 0 || code == "" {
		return false, nil
	}
	var coverage models.JavLtxlibCode
	err := store.conn.WithContext(ctx).Where("code = ?", code).First(&coverage).Error
	if err != nil {
		if err == gorm.ErrRecordNotFound {
			return false, nil
		}
		return false, fmt.Errorf("load ltxlib coverage %s: %w", code, err)
	}
	if !coverage.InLibrary {
		return false, nil
	}
	tag, err := store.ensureJavTagByName(ctx, javLtxTagName)
	if err != nil {
		return false, err
	}
	if err := store.AddJavTagToJavs(ctx, tag.ID, []int64{javID}); err != nil {
		return false, err
	}
	// 新入库只打 LTX 标签，不进「洗版」——洗版只对存量那一轮生效。
	return true, nil
}

// LtxlibStats 给接口/脚本看的简单统计。
func (store *Store) LtxlibStats(ctx context.Context) (map[string]int64, error) {
	stats := map[string]int64{}
	var total, found int64
	if err := store.conn.WithContext(ctx).Model(&models.JavLtxlibCode{}).Count(&total).Error; err != nil {
		return nil, err
	}
	if err := store.conn.WithContext(ctx).Model(&models.JavLtxlibCode{}).Where("in_library = ?", true).Count(&found).Error; err != nil {
		return nil, err
	}
	stats["checked"] = total
	stats["found"] = found
	pending, err := store.ListLtxlibPending(ctx, 2000)
	if err != nil {
		return nil, err
	}
	stats["pending"] = int64(len(pending))
	return stats, nil
}

func (store *Store) ensureJavTagByName(ctx context.Context, name string) (*models.JavTag, error) {
	var tag models.JavTag
	err := store.conn.WithContext(ctx).Where("name = ?", name).Order("is_user DESC, id").First(&tag).Error
	if err == nil {
		return &tag, nil
	}
	if err != gorm.ErrRecordNotFound {
		return nil, fmt.Errorf("find jav tag %q: %w", name, err)
	}
	return store.CreateJavTag(ctx, name)
}

func (store *Store) ensureJavFavoriteGroup(ctx context.Context, name string) (*models.JavFavoriteGroup, bool, error) {
	var group models.JavFavoriteGroup
	err := store.conn.WithContext(ctx).
		Where("entity_type = ? AND name = ?", JavFavoriteEntityJav, name).
		First(&group).Error
	if err == nil {
		return &group, false, nil
	}
	if err != gorm.ErrRecordNotFound {
		return nil, false, fmt.Errorf("find favorite group %q: %w", name, err)
	}
	created, err := store.CreateJavFavoriteGroup(ctx, JavFavoriteEntityJav, name)
	if err != nil {
		return nil, false, err
	}
	return created, true, nil
}

func (store *Store) countJavTagMaps(ctx context.Context, tagID int64, javIDs []int64) (int64, error) {
	var count int64
	err := store.conn.WithContext(ctx).Model(&models.JavTagMap{}).
		Where("jav_tag_id = ? AND jav_id IN ?", tagID, javIDs).Count(&count).Error
	if err != nil {
		return 0, fmt.Errorf("count jav tag maps: %w", err)
	}
	return count, nil
}

func normalizeLtxlibCodes(codes []string) []string {
	seen := make(map[string]struct{}, len(codes))
	out := make([]string, 0, len(codes))
	for _, code := range codes {
		code = strings.ToUpper(strings.TrimSpace(code))
		if code == "" {
			continue
		}
		if _, ok := seen[code]; ok {
			continue
		}
		seen[code] = struct{}{}
		out = append(out, code)
	}
	return out
}
