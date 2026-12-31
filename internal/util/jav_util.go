package util

import (
	"fmt"
	"path/filepath"
	"regexp"
	"strings"

	"javboss/internal/models"
)

// Accept patterns like "ipx-633", "ipx633", "ipx633_ch", "ipx-714c" (letter suffix ignored).
var CodeRe = regexp.MustCompile(`(?i)(3dsvr|[a-z]{2,6})[-_ ]?(\d{2,5})([a-z]{0,2})`)

var (
	fc2PPVCodeRe = regexp.MustCompile(`(?i)(^|[^a-z0-9])fc2[-_ ]*ppv[-_ ]*([0-9]+)`)
	// 旧片库里常见不带 PPV 的写法：FC2-2714057 / FC2_2714057。
	fc2BareCodeRe               = regexp.MustCompile(`(?i)(^|[^a-z0-9])fc2[-_ ]([0-9]{5,9})([^a-z0-9]|$)`)
	alphaNumericUncensoredRe    = regexp.MustCompile(`(?i)(^|[^a-z0-9])([a-z]+)(?:\s*([-_ ])\s*)?(\d{2,})([^a-z0-9]|$)`)
	mixedPrefixUncensoredRe     = regexp.MustCompile(`(?i)(^|[^a-z0-9])([a-z0-9]*[a-z][a-z0-9]*\d[a-z0-9]*[a-z][a-z0-9]*)[-_ ](\d{2,})([^a-z0-9]|$)`)
	mixedPrefixCensoredRe       = regexp.MustCompile(`(?i)(^|[^a-z0-9])([a-z][a-z0-9]{1,5})[-_ ](\d{2,5})([a-z]{0,2})([^a-z0-9]|$)`)
	pureNumericUncensoredCodeRe = regexp.MustCompile(`(^|[^0-9])(\d{4,}[-_]\d{2,})([^0-9]|$)`)
	explicitShortCodeRe         = regexp.MustCompile(`(?i)(^|[^a-z0-9])([a-z]{2,6})[-_ ](\d{2})([a-z]{0,2})([^a-z0-9]|$)`)
	// mgstage amateur codes carry a numeric prefix (259LUXU-1906, 390JAC-123).
	prefixedCensoredCodeRe = regexp.MustCompile(`(?i)(^|[^a-z0-9])(\d{2,4})([a-z]{2,6})[-_ ]?(\d{2,5})([a-z]{0,2})([^a-z0-9]|$)`)
)

func ExtractCodeFromName(name string) []string {
	return ExtractJavCodeCandidates(name).All()
}

func ExtractUncensoredCodesFromName(name string) []string {
	return ExtractJavCodeCandidates(name).Uncensored
}

// JavCodeCandidates keeps the codes a filename yields in the group they belong
// to: censored works, uncensored works and FC2 PPV works. FC2 is kept apart
// because the generic patterns truncate its PPV number and pick up site-name
// prefixes from the same filename.
type JavCodeCandidates struct {
	Censored   []string
	Uncensored []string
	FC2        []string
}

// NormalizeJavCode uppercases a code while keeping separators and leading zeros.
func NormalizeJavCode(code string) string {
	return strings.ToUpper(strings.TrimSpace(code))
}

// NormalizeJavScrapeOverride uppercases a scrape override while keeping its
// skip/manual mode so callers can tell a manual code from an automatic one.
func NormalizeJavScrapeOverride(raw string) string {
	raw = strings.TrimSpace(raw)
	if strings.EqualFold(raw, models.JavScrapeOverrideSkip) {
		return models.JavScrapeOverrideSkip
	}
	if strings.HasPrefix(strings.ToLower(raw), models.JavScrapeOverrideManualPrefix) {
		code := strings.TrimSpace(raw[len(models.JavScrapeOverrideManualPrefix):])
		if code == "" {
			return ""
		}
		return models.JavScrapeOverrideManualPrefix + NormalizeJavCode(code)
	}
	return NormalizeJavCode(raw)
}

// ExtractJavCodeCandidates splits the codes found in a filename into censored,
// uncensored and FC2 groups. An FC2 filename yields only the FC2 group: the
// generic patterns would also produce a truncated PPV number.
func ExtractJavCodeCandidates(name string) JavCodeCandidates {
	base := strings.TrimSuffix(filepath.Base(name), filepath.Ext(name))
	if codes := extractFC2PPVCodes(base); len(codes) > 0 {
		return JavCodeCandidates{FC2: codes}
	}
	return JavCodeCandidates{
		Censored:   extractCensoredCodesFromName(base),
		Uncensored: extractUncensoredCodesFromName(base),
	}
}

// All flattens the groups in lookup order (censored, uncensored, FC2) without
// repeating a code that matched more than one extraction rule.
func (codes JavCodeCandidates) All() []string {
	var out []string
	seen := make(map[string]struct{})
	appendUniqueCodes(&out, seen, codes.Censored)
	appendUniqueCodes(&out, seen, codes.Uncensored)
	appendUniqueCodes(&out, seen, codes.FC2)
	return out
}

// Empty reports whether no candidate code was found.
func (codes JavCodeCandidates) Empty() bool {
	return len(codes.Censored) == 0 && len(codes.Uncensored) == 0 && len(codes.FC2) == 0
}

func extractFC2PPVCodes(base string) []string {
	var out []string
	seen := make(map[string]struct{})
	for _, match := range fc2PPVCodeRe.FindAllStringSubmatch(base, -1) {
		appendUniqueCode(&out, seen, "FC2-PPV-"+match[2])
	}
	for _, match := range fc2BareCodeRe.FindAllStringSubmatch(base, -1) {
		appendUniqueCode(&out, seen, "FC2-PPV-"+match[2])
	}
	return out
}

func isFC2SourceName(base string) bool {
	return fc2PPVCodeRe.MatchString(base) || fc2BareCodeRe.MatchString(base)
}

func extractUncensoredCodesFromName(base string) []string {
	// FC2 lives in its own candidate group; the generic patterns would only
	// yield truncated PPV numbers here.
	if isFC2SourceName(base) {
		return nil
	}
	var out []string
	seen := make(map[string]struct{})

	for _, m := range mixedPrefixUncensoredRe.FindAllStringSubmatch(base, -1) {
		if len(m) < 4 {
			continue
		}
		appendUniqueCode(&out, seen, fmt.Sprintf("%s-%s", strings.TrimSpace(m[2]), strings.TrimSpace(m[3])))
	}

	for _, m := range alphaNumericUncensoredRe.FindAllStringSubmatch(base, -1) {
		if len(m) < 5 {
			continue
		}
		prefix := normalizeUncensoredAlphaPrefix(m[2])
		separator := strings.TrimSpace(m[3])
		number := strings.TrimSpace(m[4])
		if separator == "" {
			appendUniqueCode(&out, seen, prefix+number)
		}
		if separator != "" || len(prefix) > 1 {
			appendUniqueCode(&out, seen, fmt.Sprintf("%s-%s", prefix, number))
		}
	}

	for _, m := range pureNumericUncensoredCodeRe.FindAllStringSubmatch(base, -1) {
		if len(m) < 3 {
			continue
		}
		appendUniqueCode(&out, seen, strings.TrimSpace(m[2]))
	}

	for _, m := range explicitShortCodeRe.FindAllStringSubmatch(base, -1) {
		if len(m) < 5 {
			continue
		}
		prefix := strings.ToUpper(strings.TrimSpace(m[2]))
		number := strings.ToUpper(strings.TrimSpace(m[3]))
		suffix := strings.ToUpper(strings.TrimSpace(m[4]))
		base := fmt.Sprintf("%s-%s", prefix, number)
		appendUniqueCode(&out, seen, base)
		if suffix != "" {
			appendUniqueCode(&out, seen, base+suffix)
		}
	}
	return out
}

func normalizeUncensoredAlphaPrefix(prefix string) string {
	prefix = strings.TrimSpace(prefix)
	if prefix == "" {
		return ""
	}
	if len(prefix) == 1 {
		return strings.ToLower(prefix)
	}
	prefix = strings.ToLower(prefix)
	return strings.ToUpper(prefix[:1]) + prefix[1:]
}

func extractCensoredCodesFromName(base string) []string {
	// FC2 belongs to uncensored extraction; generic patterns would produce
	// truncated PPV numbers and unrelated codes from site-name prefixes.
	if isFC2SourceName(base) {
		return nil
	}
	var out []string
	seen := make(map[string]struct{})

	// Prefixed codes must keep their leading digits: mgstage only answers when
	// the prefix is present (259LUXU-1906, not LUXU-1906).
	for _, m := range prefixedCensoredCodeRe.FindAllStringSubmatch(base, -1) {
		if len(m) < 6 {
			continue
		}
		suffix := strings.ToUpper(strings.TrimSpace(m[5]))
		number := normalizeNumber(m[4])
		full := fmt.Sprintf("%s%s-%s", strings.TrimSpace(m[2]), strings.ToUpper(m[3]), number)
		appendUniqueCode(&out, seen, full)
		if suffix != "" {
			appendUniqueCode(&out, seen, full+suffix)
		}
	}

	matches := CodeRe.FindAllStringSubmatch(base, -1)
	for _, m := range matches {
		if len(m) < 3 {
			continue
		}
		suffix := strings.ToUpper(strings.TrimSpace(m[3]))
		base := formatCensoredCode(m[1], m[2])
		appendUniqueCode(&out, seen, base)
		if suffix != "" {
			appendUniqueCode(&out, seen, base+suffix)
		}
	}
	for _, m := range mixedPrefixCensoredRe.FindAllStringSubmatch(base, -1) {
		if len(m) < 5 {
			continue
		}
		suffix := strings.ToUpper(strings.TrimSpace(m[4]))
		base := formatCensoredCode(m[2], m[3])
		appendUniqueCode(&out, seen, base)
		if suffix != "" {
			appendUniqueCode(&out, seen, base+suffix)
		}
	}
	return out
}

func appendUniqueCodes(out *[]string, seen map[string]struct{}, codes []string) {
	for _, code := range codes {
		appendUniqueCode(out, seen, code)
	}
}

func appendUniqueCode(out *[]string, seen map[string]struct{}, code string) {
	code = NormalizeJavCode(code)
	if code == "" {
		return
	}
	if _, ok := seen[code]; ok {
		return
	}
	seen[code] = struct{}{}
	*out = append(*out, code)
}

// normalizeNumber trims leading zeros but keeps at least three digits (padding back if needed).
func normalizeNumber(num string) string {
	num = strings.TrimLeft(num, "0")
	if len(num) == 0 {
		num = "0"
	}
	if len(num) < 3 {
		num = fmt.Sprintf("%0*s", 3, num)
	}
	return strings.ToUpper(num)
}

// 3DSVR uses four digits. Other prefixes retain the usual three-digit minimum.
func formatCensoredCode(prefix, number string) string {
	prefix = strings.ToUpper(prefix)
	width := 3
	if prefix == "3DSVR" {
		width = 4
	}
	return fmt.Sprintf("%s-%0*s", prefix, width, strings.TrimLeft(number, "0"))
}
