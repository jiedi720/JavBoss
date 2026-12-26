package metadata

import (
	"regexp"
	"strings"
)

// makerPrefixes maps the labels MGStage prints without their maker number to
// the number that belongs in front of the code (259LUXU-1906 instead of
// LUXU-1906).
var makerPrefixes = map[string]string{
	"LUXU":  "259",
	"JAC":   "390",
	"GANA":  "200",
	"MIUM":  "300",
	"NTK":   "300",
	"SCUTE": "326",
}

// MakerPrefix returns the MGStage maker number for a label, if it has one.
func MakerPrefix(label string) (string, bool) {
	prefix, ok := makerPrefixes[strings.ToUpper(strings.TrimSpace(label))]
	return prefix, ok
}

// DisplayCode returns the code as the source labels it, adding the MGStage maker
// prefix when the stored code omits it.
func DisplayCode(code string) string {
	trimmed := strings.ToUpper(strings.TrimSpace(code))
	label := trimmed
	if index := strings.Index(trimmed, "-"); index > 0 {
		label = trimmed[:index]
	}
	prefix, ok := makerPrefixes[label]
	if !ok || strings.HasPrefix(trimmed, prefix) {
		return trimmed
	}
	return prefix + trimmed
}

// amateurCastCode matches the Hunter / amateur codes whose cast is only listed
// on av-wiki (HUBLK-084, 259LUXU-1906, 390JAC-068).
var amateurCastCode = regexp.MustCompile(`(?i)^(?:HUBLK|(?:\d{2,4})?(?:LUXU|JAC))[-_ ]?\d`)

// siroCastCode matches the MGS 素人 codes (SIRO-1690). Mgstage is the right
// source for the work itself, but it prints the studio's stage names for the
// cast, so the real actress names are taken from JavDB instead.
var siroCastCode = regexp.MustCompile(`(?i)^SIRO[-_ ]?\d`)

// PrefersCastFromJavDB reports whether actresses for this code must come from
// JavDB even though the work was scraped elsewhere.
func PrefersCastFromJavDB(code string) bool {
	return siroCastCode.MatchString(strings.TrimSpace(code))
}

// PrefersCastFromAVWiki reports whether actresses for this code should come from
// av-wiki before the regular metadata sources.
func PrefersCastFromAVWiki(code string) bool {
	return amateurCastCode.MatchString(strings.TrimSpace(code))
}
