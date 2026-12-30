package scrape

import (
	"regexp"
	"strings"
)

// Scrape source identifiers used by the global priority configuration.
// These are stable config values; only sources backed by a real provider are
// queried, the rest are placeholders kept so the configured order matches the
// reference priority list and can light up once a crawler is added.
const (
	SourceDmm         = "dmm"
	SourceMgstage     = "mgstage"
	SourceJavlibrary  = "javlibrary"
	SourceAvbase      = "avbase"
	SourceHboxJP      = "hbox_jp"
	SourceJavDB       = "javdb"
	SourceJavBus      = "javbus"
	SourceJav321      = "jav321"
	SourceAvmoo       = "avmoo"
	SourceMmtv        = "mmtv"
	SourceAirav       = "airav_io"
	SourceFreejavbt   = "freejavbt"
	SourceMissAV      = "miss_av"
	SourceCarib       = "carib"
	SourceFaleno      = "faleno"
	Source1Pondo      = "1pondo"
	Source10Musume    = "10musume"
	SourceAvsox       = "avsox"
	SourceAVWiki      = "avwiki"
	SourceJavdatabase = "javdatabase"
	SourceJPHoo       = "jphoo"
	SourceJavmenu     = "javmenu"
	SourceFc2         = "fc2"
	SourceFc2Hub      = "fc2_hub"
	SourceR18Dev      = "r18dev"
)

// Code categories map to one priority list each.
const (
	CodeCensored   = "censored"
	CodeUncensored = "uncensored"
	CodeAmateur    = "amateur"
	CodeFC2        = "fc2"
)

// DefaultPriority is the reference order shown in the settings UI. Sources
// without a backing provider are queried as no-ops until implemented.
var DefaultPriority = map[string][]string{
	CodeCensored:   {SourceJavdatabase, SourceJPHoo, SourceJavmenu, SourceDmm, SourceFaleno, SourceMgstage, SourceJavlibrary, SourceAvbase, SourceHboxJP, SourceJavDB, SourceJavBus, SourceJav321, SourceAvmoo, SourceMmtv, SourceAirav, SourceFreejavbt, SourceR18Dev, SourceMissAV},
	CodeUncensored: {SourceCarib, SourceJavdatabase, SourceJPHoo, SourceJavmenu, Source1Pondo, Source10Musume, SourceAvbase, SourceJavBus, SourceJavDB, SourceAvsox, SourceMmtv, SourceAirav, SourceFreejavbt, SourceMissAV},
	CodeAmateur:    {SourceAVWiki, SourceJavdatabase, SourceJPHoo, SourceJavmenu, SourceMgstage, SourceCarib, Source1Pondo, Source10Musume, SourceJavlibrary, SourceAvsox, SourceAvmoo, SourceJavBus, SourceJavDB, SourceJav321, SourceMmtv, SourceAirav, SourceFreejavbt, SourceMissAV},
	CodeFC2:        {SourceFc2, SourceFc2Hub, SourceJPHoo, SourceJavDB, SourceAvsox, SourceMmtv, SourceAirav, SourceFreejavbt, SourceMissAV},
}

// AllSourceIDs lists every known source in display order.
var AllSourceIDs = []string{
	SourceDmm, SourceFaleno, SourceMgstage, SourceJavlibrary, SourceAvbase, SourceHboxJP,
	SourceJavDB, SourceJavBus, SourceJav321, SourceAvmoo, SourceMmtv,
	SourceAirav, SourceFreejavbt, SourceMissAV, SourceCarib, Source1Pondo,
	Source10Musume, SourceAvsox, SourceAVWiki, SourceJavdatabase, SourceJPHoo, SourceJavmenu, SourceFc2, SourceFc2Hub, SourceR18Dev,
}

// ConfigKeyForCode returns the config key that stores one category's priority.
func ConfigKeyForCode(category string) string {
	return "jav_scrape_priority_" + category
}

var (
	fc2CodeRe    = regexp.MustCompile(`(?i)^fc2(?:[-_]?ppv)?[-_]?\d+`)
	pureNumRe    = regexp.MustCompile(`^\d{4,}[-_]\d{2,}`)
	alphaNumRe   = regexp.MustCompile(`(?i)^\d+[a-z]+[-_]\d+`)
	letterCodeRe = regexp.MustCompile(`(?i)^[a-z]{2,6}[-_]?\d{2,5}[a-z]{0,2}$`)
	// JAC-123 and 259LUXU-1905 only exist on mgstage, so it must be asked first.
	mgstageCodeRe = regexp.MustCompile(`(?i)^(\d{2,4})?(JAC|LUXU)[-_]?\d{2,5}`)
)

// ClassifyCode returns the category for a JAV code.
//
//   - FC2-PPV-1234 / FC2-1234            -> fc2
//   - 030919-047 / 123456_001            -> uncensored (pure numbers)
//   - 259LUXU-1905 / 1pondo-xxx (digit+letters) -> amateur
//   - LUXU-1905 / IPX-228                -> censored (letters + number)
//
// Unknown codes fall back to censored so they still get a usable priority list.
// prefixedCodePartsRe splits codes like 259LUXU-1906 into prefix/label/number.
var prefixedCodePartsRe = regexp.MustCompile(`(?i)^(\d{2,4})([a-z]{2,6})[-_ ]?(\d{2,5})([a-z]{0,2})$`)

// bareLabelCodeRe matches files that only carry the label, e.g. LUXU-1310.
var bareLabelCodeRe = regexp.MustCompile(`(?i)^([a-z]{2,6})[-_ ]?(\d{2,5})([a-z]{0,2})$`)

// mgstagePrefixByLabel holds the numeric channel prefix MGS動画 uses for labels
// whose filenames usually drop it (ラグジュTV is 259LUXU, JAC is 390JAC).
var mgstagePrefixByLabel = map[string]string{"luxu": "259", "jac": "390", "ntk": "300"}

// mgstagePrefixedCode restores the numeric prefix mgstage needs when the code
// only carries the bare label: LUXU-1310 -> 259LUXU-1310. Codes that already
// have a prefix, or labels without a known prefix, are returned untouched.
func mgstagePrefixedCode(code string) string {
	trimmed := strings.TrimSpace(code)
	if trimmed == "" || prefixedCodePartsRe.MatchString(trimmed) {
		return trimmed
	}
	m := bareLabelCodeRe.FindStringSubmatch(trimmed)
	if m == nil {
		return trimmed
	}
	prefix, ok := mgstagePrefixByLabel[strings.ToLower(m[1])]
	if !ok {
		return trimmed
	}
	rebuilt := prefix + strings.ToUpper(m[1]) + "-" + m[2]
	if m[3] != "" {
		rebuilt += strings.ToLower(m[3])
	}
	return rebuilt
}

// codeForSource keeps the numeric prefix for mgstage, which only knows the full
// spelling (259LUXU-1906), and drops it for the other sources, which only know
// the plain label (LUXU-1906).
func codeForSource(source, code string) string {
	trimmed := strings.TrimSpace(code)
	if source == SourceMgstage {
		return mgstagePrefixedCode(trimmed)
	}
	m := prefixedCodePartsRe.FindStringSubmatch(trimmed)
	if m == nil {
		return trimmed
	}
	plain := m[2] + "-" + m[3]
	if m[4] != "" {
		plain += strings.ToLower(m[4])
	}
	return plain
}
func ClassifyCode(code string) string {
	c := strings.ToUpper(strings.TrimSpace(code))
	if fc2CodeRe.MatchString(c) {
		return CodeFC2
	}
	if pureNumRe.MatchString(c) {
		return CodeUncensored
	}
	if alphaNumRe.MatchString(c) {
		return CodeAmateur
	}
	if letterCodeRe.MatchString(c) {
		return CodeCensored
	}
	return CodeCensored
}

// sourceToProvider maps a source id to the provider that can actually query it.
// Sources absent from this map are placeholders and are skipped at query time.
var sourceToProvider = map[string]Provider{
	SourceDmm:         ProviderDMM,
	SourceJav321:      ProviderJav321,
	SourceMgstage:     ProviderMgstage,
	SourceFreejavbt:   ProviderFreeJavBT,
	SourceJavDB:       ProviderJavDB,
	SourceJavBus:      ProviderJavBus,
	SourceAvmoo:       ProviderAvmoo,
	SourceAvsox:       ProviderAvsox,
	SourceCarib:       ProviderCaribbeancom,
	Source1Pondo:      Provider1Pondo,
	Source10Musume:    Provider10Musume,
	SourceFaleno:      ProviderFaleno,
	SourceAvbase:      ProviderAVBase,
	SourceJavdatabase: ProviderJavDatabase,
	SourceJPHoo:       ProviderJPHoo,
	SourceJavmenu:     ProviderJavMenu,
	SourceAirav:       ProviderAirAV,
	SourceR18Dev:      ProviderR18Dev,
	"machoav":         ProviderMachoAV,
	"avchecker":       ProviderAVChecker,
}

// ProviderForSource resolves a configured source to a usable provider.
func ProviderForSource(source string) (Provider, bool) {
	p, ok := sourceToProvider[strings.ToLower(strings.TrimSpace(source))]
	return p, ok
}

// IsRealSource reports whether a source can currently be queried.
func IsRealSource(source string) bool {
	_, ok := ProviderForSource(source)
	return ok
}

// NormalizePriorityList keeps only sources that belong to this category, drops
// duplicates and blanks, and appends any missing default source for the same
// category. Sources from another category are dropped so e.g. the uncensored
// sites never show up in the censored list.
func NormalizePriorityList(category string, list []string) []string {
	defaults := DefaultPriority[category]
	allowed := make(map[string]struct{}, len(defaults))
	for _, id := range defaults {
		allowed[id] = struct{}{}
	}
	out := make([]string, 0, len(list))
	seen := make(map[string]struct{}, len(list))
	for _, item := range list {
		id := strings.ToLower(strings.TrimSpace(item))
		if _, ok := allowed[id]; !ok {
			continue
		}
		if _, dup := seen[id]; dup {
			continue
		}
		seen[id] = struct{}{}
		out = append(out, id)
	}
	for _, id := range defaults {
		if IsRealSource(id) {
			if _, dup := seen[id]; !dup {
				out = append(out, id)
			}
		}
	}
	return out
}

// ParsePriorityConfig turns a config value ("javdb,javbus,...") into a list.
func ParsePriorityConfig(value string) []string {
	if strings.TrimSpace(value) == "" {
		return nil
	}
	return strings.Split(value, ",")
}

// DefaultPriorityConfig returns the comma-joined default for a category.
func DefaultPriorityConfig(category string) string {
	list := DefaultPriority[category]
	if len(list) == 0 {
		return ""
	}
	return strings.Join(list, ",")
}

// ResolvePriority returns the configured list for a code's category, falling
// back to defaults and normalizing for safety.
func ResolvePriority(category, configured string) []string {
	list := ParsePriorityConfig(configured)
	if len(list) == 0 {
		list = DefaultPriority[category]
	}
	return NormalizePriorityList(category, list)
}
