package scrape

import (
	"regexp"
	"strings"
)

// castDescriptorRe cuts the studio notes mgstage appends to a performer name,
// e.g. "なな 20歳 豆腐屋" → "なな".
var castDescriptorRe = regexp.MustCompile(`(?i)\s*\d{2}\s*歳.*$|\s*(AV女優|単体|出演者|さん|様|ちゃん).*$`)

// junkActorMarkers are UI labels that get picked up as cast on some pages
// (javbus/avmoo print a "▼すべて表示する" link after a truncated cast list).
var junkActorMarkers = []string{
	"表示する",
	"全て表示",
	"すべて表示",
	"全員表示",
	"もっと見る",
	"続きを読む",
}

// IsJunkActorName reports whether a scraped cast entry is really a page control
// rather than a performer name.
func IsJunkActorName(name string) bool {
	name = strings.TrimSpace(name)
	if name == "" {
		return true
	}
	if strings.HasPrefix(name, "▼") || strings.HasPrefix(name, "▲") || strings.HasPrefix(name, "▶") ||
		strings.HasPrefix(name, "■") || strings.HasPrefix(name, "●") {
		return true
	}
	for _, marker := range junkActorMarkers {
		if strings.Contains(name, marker) {
			return true
		}
	}
	return false
}

// FilterActorNames drops empty and UI-label entries, keeping the original order
// without duplicates.
func FilterActorNames(names []string) []string {
	if len(names) == 0 {
		return names
	}
	out := make([]string, 0, len(names))
	seen := make(map[string]struct{}, len(names))
	for _, raw := range names {
		name := strings.Join(strings.Fields(strings.TrimSpace(raw)), " ")
		if name == "" || IsJunkActorName(name) {
			continue
		}
		if cut := castDescriptorRe.FindStringIndex(name); cut != nil && cut[0] > 0 {
			name = strings.TrimSpace(name[:cut[0]])
		}
		if name == "" {
			continue
		}
		if _, ok := seen[name]; ok {
			continue
		}
		seen[name] = struct{}{}
		out = append(out, name)
	}
	return out
}
