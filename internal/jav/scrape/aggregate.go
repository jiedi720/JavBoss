package scrape

import (
	"context"
	"errors"
	"fmt"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode"

	"javboss/internal/util"
)

// priorityMu guards the runtime priority configuration injected from the app config.
var (
	priorityMu      sync.RWMutex
	priorityConfigs = map[string]string{}
)

// SetPriorityConfig replaces the runtime scrape priority configuration. Keys are
// ConfigKeyForCode(category) values; unknown keys are ignored on lookup.
func SetPriorityConfig(cfg map[string]string) {
	priorityMu.Lock()
	defer priorityMu.Unlock()
	next := make(map[string]string, len(cfg))
	for k, v := range cfg {
		next[k] = v
	}
	priorityConfigs = next
}

func priorityConfigFor(category string) string {
	priorityMu.RLock()
	defer priorityMu.RUnlock()
	return priorityConfigs[ConfigKeyForCode(category)]
}

// lookupSource pairs a configured source id with the provider that can query it.
type lookupSource struct {
	id       string
	provider Provider
}

// sourcesForPriority turns a priority list into usable lookup sources,
// de-duplicating providers and skipping placeholder sources.
func sourcesForPriority(list []string) []lookupSource {
	out := make([]lookupSource, 0, len(list))
	seen := make(map[Provider]bool, len(list))
	for _, id := range list {
		p, ok := ProviderForSource(id)
		if !ok || seen[p] {
			continue
		}
		seen[p] = true
		out = append(out, lookupSource{id: id, provider: p})
	}
	return out
}

// orderedSourcesForCode returns the sources to query for a code in priority
// order. Specialised providers (FC2 API, JavMenu, ...) are placed first so
// their fields win priority and the aggregate path never loses the coverage of
// the original resolver.
func orderedSourcesForCode(code string) []lookupSource {
	category := ClassifyCode(code)
	configSources := sourcesForPriority(ResolvePriority(category, priorityConfigFor(category)))
	// JAC/LUXU works live on mgstage only; put it first whatever the configured order says.
	if mgstageCodeRe.MatchString(strings.ToUpper(strings.TrimSpace(code))) {
		ordered := make([]lookupSource, 0, len(configSources)+1)
		ordered = append(ordered, lookupSource{id: ProviderMgstage.String(), provider: ProviderMgstage})
		for _, s := range configSources {
			if s.provider == ProviderMgstage {
				continue
			}
			ordered = append(ordered, s)
		}

		return ordered
	}
	seen := make(map[Provider]bool, len(configSources))
	for _, s := range configSources {
		seen[s.provider] = true
	}

	// Specialised providers lead the list; their fields take priority. JavBus
	// and JavDB are ordinary entries already present in the configured
	// priority, so leave them in place instead of hoisting them ahead of DMM.
	special := make([]lookupSource, 0, 2)
	for _, p := range providersForCode(code) {
		if p == ProviderUnknown || p == ProviderJavBus || p == ProviderJavDB || seen[p] {
			continue
		}
		seen[p] = true
		special = append(special, lookupSource{id: p.String(), provider: p})
	}
	return append(special, configSources...)
}

// FieldSource records which provider supplied one field.
type FieldSource struct {
	Key    string `json:"key"`
	Source string `json:"source"`
}

// SourceLog records one attempt in the priority walk.
type SourceLog struct {
	Source    string   `json:"source"`
	Status    string   `json:"status"`
	ElapsedMS int64    `json:"elapsed_ms"`
	Added     []string `json:"added,omitempty"`

	Message string `json:"message,omitempty"`
}

// ScrapeTrace explains how a record was assembled for the rescrape page.
type ScrapeTrace struct {
	Fields []FieldSource `json:"fields"`
	Logs   []SourceLog   `json:"logs"`
}

// trackedFields fixes the order the detail page lists fields in.
var trackedFields = []string{
	"title", "zh_title", "description", "studio", "series",
	"release_unix", "duration_min", "is_uncensored",
	"actors", "tags", "cover", "sample_images",
}

// AggregateResolve walks the sources one at a time in priority order. Each
// answer only fills the fields that are still empty, and the walk stops as soon
// as the record is complete, so a single source that has everything costs one
// request instead of one per source.
//
// Nothing is unioned: an actor, tag or sample list is adopted wholesale from the
// first source that has it, which keeps duplicates and half-translated names out
// of the record. When a later source spells the same performers in Japanese, its
// spelling replaces the earlier one.
// ResolveDescription keeps walking the configured source order until some
// source supplies a synopsis, which the normal walk may stop short of.
func (c *MetadataClient) ResolveDescription(ctx context.Context, code string) (*JavInfo, error) {
	sources := orderedSourcesForCode(code)
	info, _, err := c.resolve(ctx, code, sources, nil, false, true, false)
	return info, err
}

func (c *MetadataClient) AggregateResolve(ctx context.Context, code string, sources []lookupSource) (*JavInfo, error) {
	info, _, err := c.ResolveWithTrace(ctx, code, sources)
	return info, err
}

// perSourceTimeout stops one slow site from holding up the whole walk.
const perSourceTimeout = 20 * time.Second

// ScrapeEvent is one progress update pushed to the rescrape page while the walk
// runs, so the log fills in as each source answers.
// FieldValue is one value the page can show as soon as a source returns it.
type FieldValue struct {
	Key   string `json:"key"`
	Value any    `json:"value"`
}
type ScrapeEvent struct {
	Type      string   `json:"type"`
	Source    string   `json:"source,omitempty"`
	Status    string   `json:"status,omitempty"`
	ElapsedMS int64    `json:"elapsed_ms,omitempty"`
	Added     []string `json:"added,omitempty"`
	Message   string   `json:"message,omitempty"`
	Index     int      `json:"index,omitempty"`
	Total     int      `json:"total,omitempty"`
}

// ResolveWithTrace is AggregateResolve plus the per-field provenance and the
// per-source log the rescrape page renders.
func (c *MetadataClient) ResolveWithTrace(ctx context.Context, code string, sources []lookupSource) (*JavInfo, *ScrapeTrace, error) {
	return c.resolve(ctx, code, sources, nil, false, false, false)
}

// ResolveWithTraceStream reports every source attempt through emit as it
// happens, which lets the page show a live log instead of a spinner.
func (c *MetadataClient) ResolveWithTraceStream(ctx context.Context, code string, sources []lookupSource, emit func(ScrapeEvent)) (*JavInfo, *ScrapeTrace, error) {
	if emit == nil {
		return c.resolve(ctx, code, sources, nil, false, false, false)
	}
	return c.resolve(ctx, code, sources, emit, true, false, false)
}

func (c *MetadataClient) resolve(ctx context.Context, code string, sources []lookupSource, emit func(ScrapeEvent), fresh, needDescription, needMaleActors bool) (*JavInfo, *ScrapeTrace, error) {
	report := func(event ScrapeEvent) {
		if emit != nil {
			emit(event)
		}
	}
	if err := ctx.Err(); err != nil {
		return nil, nil, err
	}
	if len(sources) == 0 {
		return nil, &ScrapeTrace{}, ErrNotFound
	}
	// A configured source may point at a provider this client does not carry
	// (a slim registry or a removed build); skip it instead of failing the whole
	// lookup.
	usable := make([]lookupSource, 0, len(sources))
	okSources := 0
	for _, s := range sources {
		if _, err := c.providerFor(s.provider); err != nil {
			continue
		}
		usable = append(usable, s)
	}
	if len(usable) == 0 {
		return nil, &ScrapeTrace{}, ErrNotFound
	}

	state := newMergeState(code)
	var failures []error
	stagnant := 0
	total := len(usable)
	for index, s := range usable {
		if ctxErr := ctx.Err(); ctxErr != nil {
			return nil, state.trace(), ctxErr
		}
		report(ScrapeEvent{Type: "start", Source: s.id, Index: index + 1, Total: total})
		started := time.Now()
		lookupCtx, cancel := context.WithTimeout(ctx, perSourceTimeout)
		var info *JavInfo
		var err error
		finishAttempt := observe(lookupCtx, s.provider, codeForSource(s.id, code), "")
		if fresh {
			info, err = c.lookupJavByCodeFresh(lookupCtx, codeForSource(s.id, code), s.provider)
		} else {
			info, err = c.LookupJavByCode(lookupCtx, codeForSource(s.id, code), s.provider)
		}
		finishAttempt(info, err, false)
		cancel()
		elapsed := time.Since(started).Milliseconds()
		if err != nil {
			if errors.Is(err, ErrNotFound) {
				state.log(s.id, "not_found", elapsed, nil, "")
				report(ScrapeEvent{Type: "result", Source: s.id, Status: "not_found", ElapsedMS: elapsed, Index: index + 1, Total: total})
			} else {
				failures = append(failures, fmt.Errorf("aggregate source=%s code=%s: %w", s.id, code, err))
				state.log(s.id, "error", elapsed, nil, err.Error())
				report(ScrapeEvent{
					Type: "result", Source: s.id, Status: "error", ElapsedMS: elapsed,
					Message: err.Error(), Index: index + 1, Total: total,
				})
			}
			continue
		}
		if info == nil {
			state.log(s.id, "not_found", elapsed, nil, "")
			report(ScrapeEvent{Type: "result", Source: s.id, Status: "not_found", ElapsedMS: elapsed, Index: index + 1, Total: total})
			continue
		}
		okSources++
		added := state.absorb(s.id, info)
		state.log(s.id, "ok", elapsed, added, "")

		if len(added) == 0 {
			stagnant++
		} else {
			stagnant = 0
		}
		earlyOK := !needDescription || state.merged.Description != ""
		if needMaleActors {
			earlyOK = earlyOK && len(state.merged.MaleActors) > 0
		}
		coreComplete := state.complete()
		// "Complete" only covers the usual fields; a walk that was asked for
		// the male cast or the synopsis has to keep going until they arrive.
		if needMaleActors && len(state.merged.MaleActors) == 0 {
			coreComplete = false
		}
		if needDescription && state.merged.Description == "" {
			coreComplete = false
		}
		if coreComplete || (stagnant >= 3 && earlyOK) {
			break
		}
		// Three agreeing sources are enough; the tail rarely adds anything.
		if needDescription && state.merged.Description == "" {
			continue
		}
		// Only JavDB marks cast gender, so a male-actor request has to reach it.
		if needMaleActors && len(state.merged.MaleActors) == 0 {
			continue
		}
		if okSources >= 3 && state.coreReady() {
			break
		}
	}
	if !state.found() {
		if len(failures) > 0 {
			return nil, state.trace(), errors.Join(failures...)
		}
		return nil, state.trace(), ErrNotFound
	}
	return state.finish(), state.trace(), nil
}

// mergeState collects metadata from sources in priority order.
type mergeState struct {
	merged        *JavInfo
	coverFallback string
	got           bool
	fields        map[string]string
	logs          []SourceLog
}

func newMergeState(code string) *mergeState {
	return &mergeState{merged: &JavInfo{Code: code}, fields: map[string]string{}}
}

func (m *mergeState) found() bool { return m.got }

func (m *mergeState) log(source, status string, elapsed int64, added []string, message string) {
	m.logs = append(m.logs, SourceLog{
		Source:    source,
		Status:    status,
		ElapsedMS: elapsed,
		Added:     added,
		Message:   message,
	})
}

func (m *mergeState) mark(key, source string) {
	if _, ok := m.fields[key]; !ok {
		m.fields[key] = source
	}
}

func (m *mergeState) trace() *ScrapeTrace {
	trace := &ScrapeTrace{Logs: m.logs}
	for _, key := range trackedFields {
		if source, ok := m.fields[key]; ok && source != "" {
			trace.Fields = append(trace.Fields, FieldSource{Key: key, Source: source})
		}
	}
	return trace
}

// complete reports whether the record already has the fields a save needs.
// Studio, series and tags stay optional because plenty of titles do not list
// them, and waiting for them would query every source on every scrape.
func (m *mergeState) complete() bool {
	v := m.merged
	return v.Title != "" &&
		len(v.Actors) > 0 &&
		v.DurationMin > 0 &&
		v.ReleaseUnix > 0 &&
		v.Description != "" &&
		(v.CoverURL != "" || m.coverFallback != "")
}

// coreReady reports whether the essentials needed to identify the work are in
// place, which is the bar for stopping early after a few agreeing sources.
func (m *mergeState) coreReady() bool {
	v := m.merged
	return v.Title != "" && len(v.Actors) > 0 && v.ReleaseUnix > 0 && (v.CoverURL != "" || m.coverFallback != "")
}

// absorb copies the values the record is still missing and reports which fields
// the source actually filled. Scalar fields are only written while empty; lists
// are taken whole from the first source that has them.
func (m *mergeState) absorb(source string, info *JavInfo) []string {
	if info == nil {
		return nil
	}
	m.got = true
	v := m.merged
	added := make([]string, 0, 8)
	fill := func(key string) {
		added = append(added, key)
		m.mark(key, source)
	}
	if v.Provider == ProviderUnknown {
		v.Provider = info.Provider
		if info.Code != "" {
			v.Code = info.Code
		}
	}
	if v.Title == "" {
		if value := strings.TrimSpace(info.Title); value != "" {
			v.Title = value
			fill("title")
		}
	}
	if v.ZhTitle == "" {
		if value := strings.TrimSpace(info.ZhTitle); value != "" {
			v.ZhTitle = value
			fill("zh_title")
		}
	}
	if v.Description == "" {
		if value := strings.TrimSpace(info.Description); value != "" {
			v.Description = value
			fill("description")
		}
	}
	if v.Studio == "" {
		if value := strings.TrimSpace(info.Studio); value != "" {
			v.Studio = value
			fill("studio")
		}
	}
	if v.Series == "" {
		if value := strings.TrimSpace(info.Series); value != "" {
			v.Series = value
			fill("series")
		}
	}
	if v.ReleaseUnix == 0 {
		if info.ReleaseUnix > 0 {
			v.ReleaseUnix = info.ReleaseUnix
			fill("release_unix")
		}
	}
	if v.DurationMin == 0 {
		if info.DurationMin > 0 {
			v.DurationMin = info.DurationMin
			fill("duration_min")
		}
	}
	if v.IsUncensored == nil {
		if info.IsUncensored != nil {
			v.IsUncensored = info.IsUncensored
			fill("is_uncensored")
		}
	}
	if len(v.Actors) == 0 {
		if len(info.Actors) > 0 {
			v.Actors = append([]string(nil), info.Actors...)
			fill("actors")
		}
	} else {
		v.Actors = preferJapaneseNames(v.Actors, info.Actors)
	}
	// A source that marks male performers keeps them out of the actress list even
	// when another source returned the same names as a plain cast list.
	if len(info.MaleActors) > 0 {
		v.MaleActors = mergeUniqueNames(v.MaleActors, info.MaleActors)
		v.Actors = removeNames(v.Actors, info.MaleActors)
	}
	if tags := util.NormalizeJavTagNames(info.Tags); len(tags) > 0 {
		// 标签按来源优先级取第一家：只要当前源已经给出标签，后面数据源的标签
		// 一律不再并入，避免 DMM 的日文标签里混进 JavBus/JavDB 的中文叫法。
		if len(v.Tags) == 0 {
			v.Tags = tags
			fill("tags")
		}
	}
	if len(v.SampleImages) == 0 {
		if len(info.SampleImages) > 0 {
			v.SampleImages = append([]SampleImage(nil), info.SampleImages...)
			fill("sample_images")
		}
	}
	if info.CoverURL != "" {
		cover := strings.TrimSpace(info.CoverURL)
		switch {
		case strings.EqualFold(source, SourceJavDB):
			// JavDB covers usually carry a watermark, so they only fill in
			// after every other source stayed empty.
			if m.coverFallback == "" {
				m.coverFallback = cover
				m.mark("cover", source)
			}
		case strings.EqualFold(source, SourceDmm):
			// DMM 的 pl.jpg 是 2184×1468 的大图，其它源普遍只有 800×538；
			// 封面不参与“先到先得”，DMM 有就直接压过前面拿到的封面。
			v.CoverURL = cover
			fill("cover")
		default:
			if v.CoverURL == "" {
				v.CoverURL = cover
				fill("cover")
			}
		}
	}
	return added
}

func (m *mergeState) finish() *JavInfo {
	if m.merged.CoverURL == "" {
		m.merged.CoverURL = m.coverFallback
	}
	return m.merged
}

// mergeJavInfos applies the same priority walk to an already collected result
// map. It stays for callers that gathered everything up front.
func mergeJavInfos(code string, sources []lookupSource, bySource map[string]*JavInfo) *JavInfo {
	state := newMergeState(code)
	for _, s := range sources {
		if info := bySource[s.id]; info != nil {
			state.absorb(s.id, info)
		}
	}
	return state.finish()
}

// preferJapaneseNames keeps the earlier spelling unless the candidate names the
// same performers with more kana, which is how the Japanese original differs
// from a Chinese or romanised list.
func preferJapaneseNames(current, incoming []string) []string {
	if len(incoming) == 0 || len(incoming) != len(current) {
		return current
	}
	if !sameNameSet(current, incoming) && !(!hasKana(current) && hasKana(incoming)) {
		return current
	}
	if kanaCount(incoming) > kanaCount(current) {
		return append([]string(nil), incoming...)
	}
	return current
}

// sameNameSet reports whether both lists name the same performers, ignoring
// order and traditional/simplified spelling.
func sameNameSet(left, right []string) bool {
	if len(left) != len(right) {
		return false
	}
	a := make([]string, 0, len(left))
	b := make([]string, 0, len(right))
	for _, v := range left {
		a = append(a, compareName(v))
	}
	for _, v := range right {
		b = append(b, compareName(v))
	}
	sort.Strings(a)
	sort.Strings(b)
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

func compareName(value string) string {
	value = strings.TrimSpace(value)
	value = strings.NewReplacer(" ", "", "　", "", "・", "", "·", "", ".", "").Replace(value)
	value = util.SimplifyChineseName(value)
	return strings.ToLower(value)
}

func hasKana(names []string) bool {
	for _, name := range names {
		if nameHasKana(name) {
			return true
		}
	}
	return false
}

func kanaCount(names []string) int {
	total := 0
	for _, name := range names {
		for _, r := range name {
			if isKana(r) {
				total++
			}
		}
	}
	return total
}

func nameHasKana(name string) bool {
	for _, r := range name {
		if isKana(r) {
			return true
		}
	}
	return false
}

func isKana(r rune) bool {
	return unicode.In(r, unicode.Hiragana, unicode.Katakana)
}

// resolveAggregated resolves a single code through the multi-source aggregator.
func (c *MetadataClient) resolveAggregated(ctx context.Context, code string) (*JavInfo, error) {
	sources := orderedSourcesForCode(code)
	if movieRefresh(ctx) {
		info, _, err := c.resolve(ctx, code, sources, nil, true, false, false)
		return info, err
	}
	return c.AggregateResolve(ctx, code, sources)
}

// ResolveJavWithTrace resolves one code through the configured priority list and
// returns the field provenance and source log for the rescrape page.
func ResolveJavWithTrace(ctx context.Context, code string) (*JavInfo, *ScrapeTrace, error) {
	return defaultMetadataClient.ResolveWithTrace(ctx, code, orderedSourcesForCode(code))
}

// ResolveJavWithTraceStreamFiltered walks only the given source ids (for the
// "only JavDB" rescrape option); an empty filter behaves like the default walk.
func ResolveJavWithTraceStreamFiltered(ctx context.Context, code string, onlyIDs []string, emit func(ScrapeEvent)) (*JavInfo, *ScrapeTrace, error) {
	sources := orderedSourcesForCode(code)
	if len(onlyIDs) > 0 {
		allow := make(map[string]bool, len(onlyIDs))
		for _, id := range onlyIDs {
			allow[strings.ToLower(strings.TrimSpace(id))] = true
		}
		filtered := make([]lookupSource, 0, len(sources))
		for _, source := range sources {
			if allow[strings.ToLower(source.id)] {
				filtered = append(filtered, source)
			}
		}
		// Keep the specialised provider for the code when it is JavDB-only content.
		if len(filtered) == 0 {
			for _, p := range providersForCode(code) {
				if allow[strings.ToLower(p.String())] {
					filtered = append(filtered, lookupSource{id: p.String(), provider: p})
				}
			}
		}
		sources = filtered
	}
	return defaultMetadataClient.ResolveWithTraceStream(ctx, code, sources, emit)
}

// ResolveJavMaleActors asks JavDB alone for one code's male cast. JavDB is the
// only source that marks performer gender, and its detail page is what carries
// the list, so the walk must not reuse a cached search-level result: a cached
// hit has the actresses but no male cast and would answer "no male actors"
// forever.
func ResolveJavMaleActors(ctx context.Context, code string) (*JavInfo, error) {
	sources := make([]lookupSource, 0, 1)
	for _, source := range orderedSourcesForCode(code) {
		if strings.EqualFold(source.id, "javdb") {
			sources = append(sources, source)
		}
	}
	if len(sources) == 0 {
		for _, p := range providersForCode(code) {
			if strings.EqualFold(p.String(), "javdb") {
				sources = append(sources, lookupSource{id: p.String(), provider: p})
			}
		}
	}
	if len(sources) == 0 {
		return nil, ErrNotFound
	}
	info, _, err := defaultMetadataClient.resolve(ctx, code, sources, func(ScrapeEvent) {}, true, false, true)
	return info, err
}

// ResolveJavWithTraceStream is ResolveJavWithTrace with live progress events.
// ResolveJavStreamNeeds walks the sources and keeps going until the requested
// fields are filled, which the default walk may reach long before the sources
// that carry them.
func ResolveJavStreamNeeds(ctx context.Context, code string, needDescription, needMaleActors bool, emit func(ScrapeEvent)) (*JavInfo, *ScrapeTrace, error) {
	return defaultMetadataClient.resolve(ctx, code, orderedSourcesForCode(code), emit, true, needDescription, needMaleActors)
}

// ResolveJavDescription walks the source order until a synopsis is found, for
// backfilling titles whose normal walk stopped before reaching it.
func ResolveJavDescription(ctx context.Context, code string) (*JavInfo, error) {
	return defaultMetadataClient.ResolveDescription(ctx, code)
}

func ResolveJavWithTraceStream(ctx context.Context, code string, emit func(ScrapeEvent)) (*JavInfo, *ScrapeTrace, error) {
	return defaultMetadataClient.ResolveWithTraceStream(ctx, code, orderedSourcesForCode(code), emit)
} // FieldValueOf returns the value the rescrape page shows for one field key.
func FieldValueOf(key string, info *JavInfo) any {
	if info == nil {
		return nil
	}
	switch key {
	case "title":
		return info.Title
	case "zh_title":
		return info.ZhTitle
	case "description":
		return info.Description
	case "studio":
		return info.Studio
	case "series":
		return info.Series
	case "release_unix":
		return info.ReleaseUnix
	case "duration_min":
		return info.DurationMin
	case "is_uncensored":
		if info.IsUncensored == nil {
			return nil
		}
		return *info.IsUncensored
	case "actors":
		return info.Actors
	case "male_actors":
		return info.MaleActors
	case "tags":
		return info.Tags
	case "cover":
		return info.CoverURL
	case "sample_images":
		// Return the list itself so the page can show the thumbnails and save
		// them back through the same value.
		return info.SampleImages
	default:
		return nil
	}
}
func fieldValues(info *JavInfo, keys []string) []FieldValue {
	if len(keys) == 0 {
		return nil
	}
	out := make([]FieldValue, 0, len(keys))
	for _, key := range keys {
		out = append(out, FieldValue{Key: key, Value: FieldValueOf(key, info)})
	}
	return out
}

// mergeUniqueNames appends names that are not already present.
func mergeUniqueNames(current, incoming []string) []string {
	seen := make(map[string]struct{}, len(current))
	for _, name := range current {
		seen[name] = struct{}{}
	}
	for _, name := range incoming {
		if _, exists := seen[name]; exists {
			continue
		}
		seen[name] = struct{}{}
		current = append(current, name)
	}
	return current
}

// removeNames drops the given names from a credit list.
func removeNames(list, drop []string) []string {
	if len(list) == 0 || len(drop) == 0 {
		return list
	}
	blocked := make(map[string]struct{}, len(drop))
	for _, name := range drop {
		blocked[name] = struct{}{}
	}
	kept := make([]string, 0, len(list))
	for _, name := range list {
		if _, blocked := blocked[name]; blocked {
			continue
		}
		kept = append(kept, name)
	}
	return kept
}
