package util

import "strings"

// studioAliases maps a Japanese studio name onto the name the library keeps.
// The same maker reaches us as both spellings (プレステージ / Prestige), which
// used to land as two studios and made an already-saved value look "changed".
// English wins: it is what the sites themselves print in the English listing.
var studioAliases = map[string]string{
	"プレステージ":                        "Prestige",
	"プレステージ(prestige)":              "Prestige",
	"プレステージプレミアム":                   "PRESTIGE PREMIUM",
	"プレステージプレミアム(prestige premium)": "PRESTIGE PREMIUM",
	"マキシング":                         "MAXING",
	"カリビアンコム":                       "Caribbeancom",
	"キャットウォーク":                      "Catwalk",
	"一本道":                           "1Pondo",
	"ムゲンエンターテインメント":                 "MUGEN Entertainment",
	"スカイハイエンターテインメント":               "Sky High Entertainment",
	"オリエンタルドリーム":                    "Oriental Dream",
	"スーパーモデルメディア":                   "Super Model Media",
}

// CanonicalStudioName returns the studio name to store: a known alias resolves
// to its English form, anything else is trimmed and returned as-is. Extra text
// after a parenthesis is dropped only when the alias itself carries one, so
// プレステージプレミアム(PRESTIGE PREMIUM) still resolves.
func CanonicalStudioName(name string) string {
	cleaned := strings.TrimSpace(strings.ReplaceAll(name, "\u3000", " "))
	if cleaned == "" {
		return ""
	}
	key := strings.ToLower(cleaned)
	if alias, ok := studioAliases[key]; ok {
		return alias
	}
	// "プレステージ（PRESTIGE）" with full width brackets.
	base := cleaned
	if idx := strings.IndexAny(base, "(（"); idx > 0 {
		base = strings.TrimSpace(base[:idx])
	}
	if alias, ok := studioAliases[strings.ToLower(base)]; ok {
		return alias
	}
	return cleaned
}
