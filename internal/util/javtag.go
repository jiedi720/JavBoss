package util

import (
	"regexp"
	"strings"
)

// Tag names that are pure piracy markers and must never reach the library.
var javTagJunkFragments = []string{
	"無碼破解", "无码破解", "無修正破解", "无修正破解", "無碼流出", "无码流出",
	// 用户口径（2026-12-08）：系统同步硬造的「LTX破解」和单独的「無碼」都不要，
	// 刮到这两个一律丢掉，不再生成标签。
	"LTX破解", "無碼", "无码",
}

// multiPersonStart matches tags such as 3P、4P / 3P,4P / 2P／3P.
var multiPersonStart = regexp.MustCompile(`^\d{1,2}\s*[PＰ]`)

// NormalizeJavTagName cleans one scraped tag. The boolean is false when the tag
// is junk and should be dropped entirely.
//
//   - 無碼破解 / 无码破解 / 無修正破解 → dropped
//   - 無碼 → 無修正
//   - 3P、4P / 3P,4P / 3P／4P → 3P・4P (one canonical spelling, so duplicates merge)
func NormalizeJavTagName(name string) (string, bool) {
	cleaned := strings.TrimSpace(name)
	cleaned = strings.ReplaceAll(cleaned, "　", " ")
	if cleaned == "" {
		return "", false
	}
	compact := strings.ReplaceAll(cleaned, " ", "")
	lower := strings.ToLower(compact)
	for _, junk := range javTagJunkFragments {
		if strings.Contains(lower, strings.ToLower(junk)) {
			return "", false
		}
	}
	// Japanese shinjitai survive the traditionalisation pass and would split one
	// genre into two tags (単體作品 next to 單體作品).
	cleaned = strings.NewReplacer("単", "單").Replace(cleaned)
	if strings.Contains(cleaned, "無碼") {
		cleaned = strings.ReplaceAll(cleaned, "無碼", "無修正")
	}
	if multiPersonStart.MatchString(cleaned) {
		replaced := cleaned
		for _, sep := range []string{"、", ",", "，", "/", "／", "&", "＆"} {
			replaced = strings.ReplaceAll(replaced, sep, "・")
		}
		replaced = strings.ReplaceAll(replaced, " ", "")
		cleaned = replaced
	}
	cleaned = strings.TrimSpace(cleaned)
	if cleaned == "" {
		return "", false
	}
	return cleaned, true
}

// NormalizeJavTagNames cleans a tag list, dropping junk and de-duplicating by
// the canonical spelling while keeping the original order.
func NormalizeJavTagNames(names []string) []string {
	if len(names) == 0 {
		return nil
	}
	out := make([]string, 0, len(names))
	seen := make(map[string]struct{}, len(names))
	for _, name := range names {
		cleaned, ok := NormalizeJavTagName(name)
		if !ok {
			continue
		}
		if _, dup := seen[cleaned]; dup {
			continue
		}
		seen[cleaned] = struct{}{}
		out = append(out, cleaned)
	}
	return out
}
