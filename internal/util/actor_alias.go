package util

import "strings"

// MaxActorAliasRunes caps an alias at a realistic stage name. Scrapers
// sometimes hand back a whole title as the actor name ("内緒でエグい接客して
// くれた美人CA..."), which used to land in the alias table.
const MaxActorAliasRunes = 12

// LooksLikeActorAlias reports whether value can plausibly be a stage name.
// Used both when writing aliases and when showing a scraped profile preview, so
// junk never reaches the user as a suggested alias.
func LooksLikeActorAlias(value string) bool {
	value = strings.TrimSpace(value)
	if value == "" {
		return false
	}
	runes := []rune(value)
	if len(runes) < 1 || len(runes) > MaxActorAliasRunes {
		return false
	}
	// 素人片源会把「あかり28才」「ラグジュTV 1138」这种标题片段当演员名，
	// 真正的艺名里几乎不会出现数字，直接判为不可信。
	for _, r := range value {
		if (r >= '0' && r <= '9') || (r >= '０' && r <= '９') {
			return false
		}
	}
	// Parentheses are fine ("みなみ羽琉（みなと羽琉）"); brackets and
	// sentence punctuation mean the scraper handed us a title.
	if strings.ContainsAny(value, "「」『』【】[]、。！？!?…:：/\\|") {
		return false
	}
	// Titles keep going after a space; stage names rarely do more than once.
	if fields := strings.Fields(value); len(fields) > 2 {
		return false
	}
	return true
}
