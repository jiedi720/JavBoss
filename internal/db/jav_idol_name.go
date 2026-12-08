package db

import (
	"regexp"
	"strings"

	"javboss/internal/models"

	"gorm.io/gorm"
)

// 名称里塞别名是抓取源的通病（JavDB 之类会给出「水咲ローラ(滝澤ローラ)」）。
// 显示名只留主名，括号里的部分按别名处理；括号里是描述性标签（無碼、素人…）
// 时直接丢掉，不当作人名。

var idolDisplayNamePattern = regexp.MustCompile(`^\s*(.+?)\s*[（(]\s*([^）)]*?)\s*[）)]\s*$`)

// 括号里出现这些词就不是别名，而是说明。
var idolAliasNoise = []string{
	"無碼", "无码", "無修正", "无修正", "素人", "同人", "モデル", "女優",
	"単体", "単体作品", "企画", "熟女", "人妻", "jk", "jd", "ol",
}

// SplitIdolDisplayName turns "水咲ローラ(滝澤ローラ)" into ("水咲ローラ",
// ["滝澤ローラ"]). Names without parentheses come back untouched.
func SplitIdolDisplayName(name string) (string, []string) {
	name = strings.TrimSpace(name)
	if name == "" {
		return "", nil
	}
	m := idolDisplayNamePattern.FindStringSubmatch(name)
	if m == nil {
		return name, nil
	}
	primary := strings.TrimSpace(m[1])
	if primary == "" {
		return name, nil
	}
	var aliases []string
	inner := strings.NewReplacer("，", ",", "、", ",", "／", ",", "/", ",", "・", ",").Replace(m[2])
	for _, part := range strings.Split(inner, ",") {
		alias := strings.TrimSpace(part)
		if alias == "" || alias == primary || isAliasNoise(alias) {
			continue
		}
		aliases = append(aliases, alias)
	}
	return primary, aliases
}

func isAliasNoise(value string) bool {
	lower := strings.ToLower(value)
	for _, noise := range idolAliasNoise {
		if strings.Contains(lower, noise) {
			return true
		}
	}
	// 纯数字/字母编号、过短的串都不像人名。
	if len([]rune(value)) < 2 {
		return true
	}
	return false
}

// findOrCreateJavIdolByNameOrAliasWithGenderTx wraps the core resolver: scraped
// names such as "水咲ローラ(滝澤ローラ)" resolve to the primary name, and whatever
// sat in the parentheses is stored as an alias so搜索仍能命中。
func findOrCreateJavIdolByNameOrAliasWithGenderTx(tx *gorm.DB, name, gender string) (models.JavIdol, error) {
	primary, aliases := SplitIdolDisplayName(name)
	if primary != "" {
		name = primary
	}
	idol, err := findOrCreateJavIdolCoreTx(tx, name, gender)
	if err != nil {
		return idol, err
	}
	if err := ensureIdolAliasesTx(tx, idol.ID, aliases); err != nil {
		return idol, err
	}
	return idol, nil
}

// ensureIdolAliasesTx inserts aliases that are not on record yet.
func ensureIdolAliasesTx(tx *gorm.DB, idolID int64, aliases []string) error {
	if len(aliases) == 0 {
		return nil
	}
	for _, alias := range aliases {
		var count int64
		if err := tx.Model(&models.JavIdolAlias{}).
			Where("jav_idol_id = ? AND alias = ?", idolID, alias).
			Count(&count).Error; err != nil {
			return err
		}
		if count > 0 {
			continue
		}
		var owner int64
		if err := tx.Model(&models.JavIdolAlias{}).Where("alias = ?", alias).Count(&owner).Error; err != nil {
			return err
		}
		if owner > 0 {
			continue
		}
		if err := tx.Create(&models.JavIdolAlias{JavIdolID: idolID, Alias: alias}).Error; err != nil {
			return err
		}
	}
	return nil
}
