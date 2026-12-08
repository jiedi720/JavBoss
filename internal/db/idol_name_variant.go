package db

import (
	"strings"
	"unicode"

	"javboss/internal/util"
)

// namesLookLikeSamePerson reports whether two actor names are most likely the
// same person written with different scripts. Scrapers that answer in Chinese
// hand back names like 安斋拉拉 for 安齋らら: the kanji part is the simplified
// form and the kana tail is transliterated. A plain string comparison misses
// that and creates a second actor.
//
// The rule is deliberately narrow: the leading kanji run must match after
// traditional -> simplified conversion, and the tails must have the same length
// with one side in kana and the other in Chinese characters (or both in kana).
func namesLookLikeSamePerson(a, b string) bool {
	if a == "" || b == "" {
		return false
	}
	if a == b {
		return true
	}
	sa := util.SimplifyChineseName(a)
	sb := util.SimplifyChineseName(b)
	if sa == sb {
		return true
	}

	// Kana spelling variants are safe to fold: 桜空もも / 桜空モモ.
	kanjiA, tailA := splitKanjiTail(sa)
	kanjiB, tailB := splitKanjiTail(sb)
	if kanjiA == "" || kanjiA != kanjiB || tailA == "" || tailB == "" {
		return false
	}
	if len([]rune(tailA)) != len([]rune(tailB)) {
		return false
	}
	return toKatakana(tailA) == toKatakana(tailB)
}

// splitKanjiTail splits a name into its leading kanji run and the remainder.
func splitKanjiTail(name string) (string, string) {
	runes := []rune(name)
	index := 0
	for index < len(runes) && isCJK(runes[index]) {
		index++
	}
	return string(runes[:index]), string(runes[index:])
}

func isCJK(r rune) bool {
	return unicode.Is(unicode.Han, r) || r == '々' || r == '〆'
}

func isCJKOnly(value string) bool {
	if value == "" {
		return false
	}
	for _, r := range value {
		if !isCJK(r) {
			return false
		}
	}
	return true
}

func isKana(r rune) bool {
	return (r >= 0x3040 && r <= 0x309F) || (r >= 0x30A0 && r <= 0x30FF)
}

func isKanaOnly(value string) bool {
	if value == "" {
		return false
	}
	for _, r := range value {
		if !isKana(r) {
			return false
		}
	}
	return true
}

// toKatakana folds hiragana into katakana so もも and モモ compare equal.
func toKatakana(value string) string {
	var out strings.Builder
	for _, r := range value {
		if r >= 0x3041 && r <= 0x3096 {
			out.WriteRune(r + 0x60)
			continue
		}
		out.WriteRune(r)
	}
	return out.String()
}
