package api

import (
	"context"
	"regexp"
	"strings"

	"javboss/internal/jav/scrape"
)

// avWikiPreferredCode matches the amateur/Hunter style codes whose cast is only
// listed on av-wiki (HUBLK-084, 259LUXU-1906, 390JAC-068…).
var avWikiPreferredCode = regexp.MustCompile(`(?i)^(?:HUBLK|(?:\d{2,4})?(?:LUXU|JAC))[-_ ]?\d`)

// prefersAvWikiCast reports whether av-wiki should be asked for the actresses
// before the regular metadata sources.
func prefersAvWikiCast(code string) bool {
	return avWikiPreferredCode.MatchString(strings.TrimSpace(code))
}

// javdbPreferredCode matches MGS 素人 codes (SIRO-1690) whose own site lists
// stage names instead of the real performers.
var javdbPreferredCode = regexp.MustCompile(`(?i)^SIRO[-_ ]?\d`)

// prefersJavDBCast reports whether JavDB must supply the actresses.
func prefersJavDBCast(code string) bool {
	return javdbPreferredCode.MatchString(strings.TrimSpace(code))
}

// javdbCastNames returns the actresses JavDB lists for one code.
func javdbCastNames(ctx context.Context, code string) []string {
	return scrape.LookupActressNamesFromJavDB(ctx, code)
}

// avWikiCastNames returns the actresses av-wiki lists for one code.
func avWikiCastNames(ctx context.Context, code string) []string {

	refs, err := scrape.LookupActressRefsByCode(ctx, code)
	if err != nil {
		return nil
	}
	names := make([]string, 0, len(refs))
	seen := map[string]bool{}
	for _, ref := range refs {
		name := strings.TrimSpace(ref.Name)
		if name == "" || seen[name] {
			continue
		}
		seen[name] = true
		names = append(names, name)
	}
	return scrape.FilterActorNames(names)
}
