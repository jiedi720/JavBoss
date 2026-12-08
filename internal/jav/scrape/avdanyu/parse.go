package avdanyu

import (
	"encoding/json"
	"regexp"
	"strings"
	"unicode"

	"github.com/PuerkitoBio/goquery"
)

// boundaryLabels are the field labels that terminate a previous field's value.
// The browser helper used a regex lookahead; Go's RE2 has none, so the value is
// cut at the earliest following label instead.
var boundaryLabels = []string{
	"出演AV男優",
	"出演男優",
	"出演女優",
	"監督",
	"メーカー",
	"収録時間",
	"品番",
	"発売日",
	"出演者",
	"配信開始日",
	"商品発売日",
	"シリーズ",
	"レーベル",
	"ジャンル",
	"リンク先削除報告",
}

var (
	durationRe = regexp.MustCompile(`(\d+)`)
	dateRe     = regexp.MustCompile(`(\d{4})/(\d{1,2})/(\d{1,2})`)
	blockTags  = map[string]bool{
		"article": true, "section": true, "div": true, "p": true, "li": true,
		"ul": true, "ol": true, "h1": true, "h2": true, "h3": true, "h4": true,
		"h5": true, "h6": true, "tr": true, "td": true, "th": true, "table": true,
		"dl": true, "dt": true, "dd": true, "figure": true, "figcaption": true,
		"header": true, "footer": true, "main": true, "aside": true, "nav": true,
	}
)

// parseSearchHTML turns one rendered avdanyu search page into lookup results.
func parseSearchHTML(html, keyword string) *Result {
	result := &Result{Keyword: keyword}
	doc, err := goquery.NewDocumentFromReader(strings.NewReader(html))
	if err != nil {
		result.Error = "fetch_failed"
		result.Message = err.Error()
		return result
	}

	result.Title = normalizeSpace(doc.Find("title").First().Text())
	if isChallengePage(result.Title) {
		result.Error = "cloudflare_blocked"
		return result
	}

	doc.Find("article").Each(func(_ int, sel *goquery.Selection) {
		text := innerText(sel)
		if strings.TrimSpace(text) == "" {
			return
		}
		work := Work{
			Title:       cleanValue(normalizeSpace(sel.Find("h1, h2, h3").First().Text())),
			Code:        cleanValue(findField(text, "品番")),
			Studio:      cleanValue(findField(text, "メーカー")),
			Series:      cleanValue(findField(text, "シリーズ")),
			ReleaseDate: parseReleaseDate(findField(text, "配信開始日")),
			Actors:      parseActors(text),
		}
		if d := durationRe.FindStringSubmatch(findField(text, "収録時間")); d != nil {
			work.DurationMin = atoiSafe(d[1])
		}
		if len(work.Actors) > 0 || work.Code != "" {
			result.Works = append(result.Works, work)
		}
	})
	return result
}

func isChallengePage(title string) bool {
	lower := strings.ToLower(title)
	for _, marker := range []string{"just a moment", "请稍候", "attention required", "checking your browser"} {
		if strings.Contains(lower, marker) {
			return true
		}
	}
	return false
}

// parseActors collects male actor names from the label blocks.
func parseActors(text string) []string {
	var actors []string
	seen := map[string]bool{}
	// Declared first so the merge splitting below can call it recursively.
	var add func(name string)
	add = func(name string) {
		name = normalizeSpace(name)
		name = strings.TrimSpace(strings.Trim(name, ",、×✕"))
		if name == "" {
			return
		}
		// avdanyu writes a multi-actor row as one space separated run ("大沢真司
		// 黒田将稔", "清水健 イタリアン高橋 花岡じった 森林原人"). Split it before
		// storing so a merged entry can never reach the database; single names in
		// this list never contain a space.
		if parts := strings.Fields(name); len(parts) > 1 {
			for _, part := range parts {
				add(part)
			}
			return
		}
		if seen[name] || !looksLikeActorName(name) {
			return
		}
		seen[name] = true
		actors = append(actors, name)
	}

	for _, line := range strings.FieldsFunc(findField(text, "出演AV男優"), splitActorNames) {
		add(line)
	}
	// The 出演男優 line repeats the cast as one space separated run. It is only
	// used when the structured block is missing, otherwise it doubled every page
	// with a "name name name" entry.
	if len(actors) == 0 {
		if alt := findField(text, "出演男優"); alt != "" {
			for _, name := range strings.FieldsFunc(alt, splitActorNames) {
				add(name)
			}
		}
	}
	return CollapseCombinedNames(actors)
}

// CollapseCombinedNames drops entries that are nothing but two or more of the
// other names joined by spaces. Some avdanyu pages repeat the cast twice: once
// per actor and once as a single space-separated run, which produced junk like
// "トイボーイ相沢 村田謙" sitting next to both real names.
func CollapseCombinedNames(names []string) []string {
	clean := make([]string, 0, len(names))
	seen := make(map[string]struct{}, len(names))
	for _, name := range names {
		name = strings.TrimSpace(name)
		if name == "" {
			continue
		}
		key := joinNameFields(name)
		if _, ok := seen[key]; ok {
			continue
		}
		seen[key] = struct{}{}
		clean = append(clean, name)
	}
	if len(clean) < 3 {
		return clean
	}
	out := make([]string, 0, len(clean))
	for _, name := range clean {
		if isCombinedActorName(name, clean) {
			continue
		}
		out = append(out, name)
	}
	return out
}

func isCombinedActorName(name string, all []string) bool {
	fields := strings.Fields(name)
	if len(fields) < 2 {
		return false
	}
	// "A B" is a concatenation when either side is already a complete listed
	// name: a row like "マッスル澤野 えりぐち" glues a known name to a fragment
	// that never appears on its own, and splitting on every field alone would
	// miss it.
	for i := 1; i < len(fields); i++ {
		if hasActorName(all, strings.Join(fields[:i], " "), name) {
			return true
		}
		if hasActorName(all, strings.Join(fields[i:], " "), name) {
			return true
		}
	}
	return false
}

func hasActorName(all []string, target, exclude string) bool {
	for _, name := range all {
		if name == exclude {
			continue
		}
		if joinNameFields(name) == target {
			return true
		}
	}
	return false
}

// joinNameFields normalises runs of whitespace so two spellings of the same
// combined entry still compare equal.
func joinNameFields(name string) string {
	return strings.Join(strings.Fields(name), " ")
}

// splitActorNames splits a label value into individual names.
func splitActorNames(r rune) bool {
	// '×' joins co-stars on some pages ("玉木玲×鳴沢賢一") and used to survive as
	// a trailing character on the last name.
	return r == '\n' || r == '\r' || r == ',' || r == '、' || r == '/' || r == '×' || r == '✕'
}

// findField returns the value that follows label up to the next field label.
func findField(text, label string) string {
	idx := strings.Index(text, label)
	if idx < 0 {
		return ""
	}
	rest := text[idx+len(label):]
	rest = strings.TrimLeft(rest, " \t")
	rest = strings.TrimPrefix(rest, "：")
	rest = strings.TrimPrefix(rest, ":")
	rest = strings.TrimLeft(rest, " \t")
	if cut := earliestBoundary(rest); cut >= 0 {
		rest = rest[:cut]
	}
	return normalizeSpace(rest)
}

// earliestBoundary reports the offset of the first following field label.
func earliestBoundary(s string) int {
	best := -1
	for _, label := range boundaryLabels {
		if i := strings.Index(s, label); i >= 0 && (best < 0 || i < best) {
			best = i
		}
	}
	for _, colon := range []string{"：", ":"} {
		if i := strings.Index(s, "出演"+colon); i >= 0 && (best < 0 || i < best) {
			best = i
		}
	}
	return best
}

func parseReleaseDate(raw string) string {
	m := dateRe.FindStringSubmatch(raw)
	if m == nil {
		return ""
	}
	month := m[2]
	if len(month) == 1 {
		month = "0" + month
	}
	day := m[3]
	if len(day) == 1 {
		day = "0" + day
	}
	return m[1] + "-" + month + "-" + day
}

func atoiSafe(s string) int {
	n := 0
	for _, r := range s {
		if r < '0' || r > '9' {
			break
		}
		n = n*10 + int(r-'0')
	}
	return n
}

// innerText approximates the browser's innerText: block elements and <br>
// become line breaks so label values keep their original line structure.
func innerText(sel *goquery.Selection) string {
	var b strings.Builder
	var walk func(*goquery.Selection)
	walk = func(cur *goquery.Selection) {
		cur.Contents().Each(func(_ int, child *goquery.Selection) {
			name := goquery.NodeName(child)
			if name == "#text" {
				b.WriteString(child.Text())
				return
			}
			if name == "br" {
				b.WriteString("\n")
				return
			}
			if name == "script" || name == "style" {
				return
			}
			block := blockTags[name]
			if block {
				b.WriteString("\n")
			}
			walk(child)
			if block {
				b.WriteString("\n")
			}
		})
	}
	walk(sel)
	return b.String()
}

// cleanValue drops placeholder dashes that avdanyu prints for empty fields.
func cleanValue(s string) string {
	trimmed := strings.TrimSpace(s)
	if trimmed == "" {
		return ""
	}
	if strings.Trim(trimmed, "-—–ー") == "" {
		return ""
	}
	return trimmed
}

// normalizeSpace collapses runs of spaces/tabs but keeps line breaks.
func normalizeSpace(s string) string {
	s = strings.ReplaceAll(s, "\u00a0", " ")
	fields := strings.FieldsFunc(s, func(r rune) bool { return r == ' ' || r == '\t' })
	return strings.TrimSpace(strings.Join(fields, " "))
}

// actorNameJunk matches page labels that used to leak into the cast list when the
// value ran past the next field (for example "発売日：2012/02/01", whose date was
// then split on "/" into "01" and "02" and stored as actors).
var actorNameJunk = []string{
	"発売日", "配信開始", "商品発売", "収録時間", "メーカー", "シリーズ",
	"レーベル", "ジャンル", "品番", "出演", "監督", "&nbsp", "&amp",
	// The cast block on some pages ends with a site search link.
	"検索",
	// Camera angle labels such as 主観 / 完全主観 are not people.
	"主観",
	// Role words left behind after splitting a "女優×男優" row.
	"女優", "男優",
}

// looksLikeActorName keeps real names and drops field labels, numbers and the
// leftovers of a broken extraction.
func looksLikeActorName(name string) bool {
	if name == "" {
		return false
	}
	if strings.ContainsAny(name, "：:&=<>") {
		return false
	}
	for _, junk := range actorNameJunk {
		if strings.Contains(name, junk) {
			return false
		}
	}
	letters := 0
	for _, r := range name {
		if unicode.IsLetter(r) {
			letters++
		}
	}
	// "01", "2012" and similar page numbers have no letters at all, while real
	// names may be a single character (杏).
	return letters >= 1
}

// ParseRestSearch reads the site's WordPress REST search payload. The front-end
// search page stopped rendering <article> blocks, so the HTML parser finds
// nothing there; the REST endpoint keeps returning the same posts, one JSON
// object per work, with the cast inside the rendered content.
func ParseRestSearch(raw, keyword string) *Result {
	result := &Result{Keyword: keyword}
	body := strings.TrimSpace(raw)
	if i := strings.Index(body, "["); i >= 0 {
		body = body[i:]
	}
	if j := strings.LastIndex(body, "]"); j >= 0 {
		body = body[:j+1]
	}
	var posts []struct {
		Link  string `json:"link"`
		Title struct {
			Rendered string `json:"rendered"`
		} `json:"title"`
		Content struct {
			Rendered string `json:"rendered"`
		} `json:"content"`
	}
	if err := json.Unmarshal([]byte(htmlUnescape(body)), &posts); err != nil {
		result.Error = "fetch_failed"
		result.Message = err.Error()
		return result
	}
	for _, post := range posts {
		text := htmlToText(post.Content.Rendered)
		if strings.TrimSpace(text) == "" {
			continue
		}
		work := Work{
			Title:       cleanValue(normalizeSpace(htmlUnescape(post.Title.Rendered))),
			Code:        cleanValue(firstNonEmpty(findField(text, "メーカー品番"), findField(text, "配信品番"), findField(text, "品番"))),
			Studio:      cleanValue(findField(text, "メーカー")),
			Series:      cleanValue(findField(text, "シリーズ")),
			ReleaseDate: parseReleaseDate(findField(text, "配信開始日")),
			Actors:      parseActors(text),
		}
		if d := durationRe.FindStringSubmatch(findField(text, "収録時間")); d != nil {
			work.DurationMin = atoiSafe(d[1])
		}
		if work.Code != "" || len(work.Actors) > 0 {
			result.Works = append(result.Works, work)
		}
	}
	return result
}

// htmlToText turns the escaped post body into the plain text the field labels
// live in: entities are decoded (the content is double escaped) and every tag
// becomes a line break so labels never glue onto the previous value.
func htmlToText(s string) string {
	s = htmlUnescape(htmlUnescape(s))
	s = brRe.ReplaceAllString(s, "\n")
	s = tagRe.ReplaceAllString(s, " ")
	return normalizeLines(htmlUnescape(s))
}

var (
	brRe  = regexp.MustCompile(`(?i)<br\s*/?>`)
	tagRe = regexp.MustCompile(`(?s)<[^>]+>`)
)

func htmlUnescape(s string) string {
	r := strings.NewReplacer(
		"&lt;", "<", "&gt;", ">", "&quot;", "\"", "&#038;", "&", "&amp;", "&",
		"&#039;", "'", "&nbsp;", " ", "\u00a0", " ",
	)
	return r.Replace(s)
}

func normalizeLines(s string) string {
	lines := strings.Split(s, "\n")
	out := make([]string, 0, len(lines))
	for _, line := range lines {
		if trimmed := strings.TrimSpace(line); trimmed != "" {
			out = append(out, normalizeSpace(trimmed))
		}
	}
	return strings.Join(out, "\n")
}

func firstNonEmpty(values ...string) string {
	for _, v := range values {
		if strings.TrimSpace(v) != "" {
			return v
		}
	}
	return ""
}
