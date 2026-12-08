package scrape

import (
	"context"
	"errors"
	"reflect"
	"testing"
)

type fakeMovieProvider struct {
	info *JavInfo
	err  error
}

func (f fakeMovieProvider) LookupJavByCode(ctx context.Context, code string) (*JavInfo, error) {
	return f.info, f.err
}

func TestClassifyCode(t *testing.T) {
	cases := []struct{ code, want string }{
		{"FC2-PPV-123456", CodeFC2},
		{"FC2-123456", CodeFC2},
		{"030919-047", CodeUncensored},
		{"123456_001", CodeUncensored},
		{"259LUXU-1905", CodeAmateur},
		{"LUXU-1905", CodeCensored},
		{"IPX-228", CodeCensored},
	}
	for _, tc := range cases {
		if got := ClassifyCode(tc.code); got != tc.want {
			t.Errorf("ClassifyCode(%q) = %q, want %q", tc.code, got, tc.want)
		}
	}
}

func TestNormalizePriorityList(t *testing.T) {
	got := NormalizePriorityList([]string{"javdb", "javdb", "", "bogus", "javbus"})
	want := []string{"javdb", "javbus", "dmm", "faleno", "mgstage", "jav321", "avmoo", "freejavbt", "carib", "1pondo", "10musume", "avsox"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("NormalizePriorityList() = %v, want %v", got, want)
	}
}

func TestResolvePriorityUsesConfig(t *testing.T) {
	got := ResolvePriority(CodeCensored, "javbus,javdb")
	want := []string{"javbus", "javdb", "dmm", "faleno", "mgstage", "jav321", "avmoo", "freejavbt", "carib", "1pondo", "10musume", "avsox"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("ResolvePriority() = %v, want %v", got, want)
	}
}

func TestResolvePriorityFallsBackToDefault(t *testing.T) {
	got := ResolvePriority(CodeCensored, "")
	want := NormalizePriorityList(DefaultPriority[CodeCensored])
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("ResolvePriority() = %v, want %v", got, want)
	}
}

func TestMergeJavInfosByPriority(t *testing.T) {
	sources := []lookupSource{{id: SourceJavBus, provider: ProviderJavBus}, {id: SourceJavDB, provider: ProviderJavDB}}
	bySource := map[string]*JavInfo{
		SourceJavBus: {
			Title:       "bus title",
			Studio:      "bus studio",
			Tags:        []string{"A", "B"},
			CoverURL:    "https://bus/cover.jpg",
			Provider:    ProviderJavBus,
			ReleaseUnix: 100,
		},
		SourceJavDB: {
			Title:       "db title",
			Series:      "db series",
			Tags:        []string{"B", "C"},
			Actors:      []string{"X"},
			CoverURL:    "https://db/cover.jpg",
			Provider:    ProviderJavDB,
			DurationMin: 71,
		},
	}
	got := mergeJavInfos("IPX-228", sources, bySource)
	if got.Title != "bus title" {
		t.Errorf("Title = %q, want bus title", got.Title)
	}
	if got.Studio != "bus studio" || got.Series != "db series" {
		t.Errorf("Studio/Series = %q/%q", got.Studio, got.Series)
	}
	if got.ReleaseUnix != 100 || got.DurationMin != 71 {
		t.Errorf("ReleaseUnix/DurationMin = %d/%d", got.ReleaseUnix, got.DurationMin)
	}
	if !reflect.DeepEqual(got.Tags, []string{"A", "B"}) {
		t.Errorf("Tags = %v", got.Tags)
	}
	if !reflect.DeepEqual(got.Actors, []string{"X"}) {
		t.Errorf("Actors = %v", got.Actors)
	}
	if got.CoverURL != "https://bus/cover.jpg" {
		t.Errorf("CoverURL = %q, want bus cover (JavDB is fallback)", got.CoverURL)
	}
}

func TestAggregateResolveMergesPriority(t *testing.T) {
	client := NewMetadataClient(map[Provider]any{
		ProviderJavBus: fakeMovieProvider{info: &JavInfo{
			Title: "bus title", Tags: []string{"A"}, CoverURL: "bus", Provider: ProviderJavBus,
		}},
		ProviderJavDB: fakeMovieProvider{info: &JavInfo{
			Title: "db title", Actors: []string{"X"}, CoverURL: "db", Provider: ProviderJavDB,
		}},
	}, nil)
	sources := []lookupSource{{id: SourceJavBus, provider: ProviderJavBus}, {id: SourceJavDB, provider: ProviderJavDB}}
	info, err := client.AggregateResolve(context.Background(), "IPX-228", sources)
	if err != nil {
		t.Fatal(err)
	}
	if info.Title != "bus title" {
		t.Errorf("Title = %q, want bus title", info.Title)
	}
	if !reflect.DeepEqual(info.Actors, []string{"X"}) {
		t.Errorf("Actors = %v", info.Actors)
	}
	if info.CoverURL != "bus" {
		t.Errorf("CoverURL = %q, want bus (JavDB fallback)", info.CoverURL)
	}
}

func TestAggregateResolveNotFound(t *testing.T) {
	client := NewMetadataClient(map[Provider]any{
		ProviderJavBus: fakeMovieProvider{err: ErrNotFound},
		ProviderJavDB:  fakeMovieProvider{err: ErrNotFound},
	}, nil)
	sources := []lookupSource{{id: SourceJavBus, provider: ProviderJavBus}, {id: SourceJavDB, provider: ProviderJavDB}}
	_, err := client.AggregateResolve(context.Background(), "IPX-228", sources)
	if !errors.Is(err, ErrNotFound) {
		t.Fatalf("error = %v, want ErrNotFound", err)
	}
}

func TestSetPriorityConfig(t *testing.T) {
	SetPriorityConfig(map[string]string{ConfigKeyForCode(CodeCensored): "javdb,javbus"})
	defer SetPriorityConfig(nil)
	if got := priorityConfigFor(CodeCensored); got != "javdb,javbus" {
		t.Fatalf("priorityConfigFor() = %q", got)
	}

	if got := orderedSourcesForCode("IPX-228"); len(got) == 0 || got[0].id != SourceJavDB {
		t.Fatalf("orderedSourcesForCode() = %v, want javdb first", got)
	}
}

// countingProvider records how many times a source was queried so the tests can
// prove the walk stops as soon as the record is complete.
type countingProvider struct {
	info  *JavInfo
	err   error
	calls int
}

func (p *countingProvider) LookupJavByCode(ctx context.Context, code string) (*JavInfo, error) {
	p.calls++
	return p.info, p.err
}

func TestAggregateResolveStopsAtFirstCompleteSource(t *testing.T) {
	first := &countingProvider{info: &JavInfo{
		Title: "first title", Description: "story", Actors: []string{"女優A"}, CoverURL: "cover", DurationMin: 120,
		ReleaseUnix: 1700000000, Provider: ProviderDMM,
	}}
	second := &countingProvider{info: &JavInfo{Title: "second title", Provider: ProviderJavBus}}
	client := NewMetadataClient(map[Provider]any{ProviderDMM: first, ProviderJavBus: second}, nil)
	sources := []lookupSource{
		{id: SourceDmm, provider: ProviderDMM},
		{id: SourceJavBus, provider: ProviderJavBus},
	}
	info, err := client.AggregateResolve(context.Background(), "IPX-228", sources)
	if err != nil {
		t.Fatal(err)
	}
	if second.calls != 0 {
		t.Errorf("second source queried %d times, want 0 once the record is complete", second.calls)
	}
	if info.Title != "first title" {
		t.Errorf("Title = %q, want first source", info.Title)
	}
}

func TestAggregateResolveFillsOnlyMissingFields(t *testing.T) {
	first := &countingProvider{info: &JavInfo{
		Title: "first title", Description: "story", Actors: []string{"女優A"}, CoverURL: "cover",
		ReleaseUnix: 1700000000, Provider: ProviderDMM,
	}}
	second := &countingProvider{info: &JavInfo{
		Title: "second title", Actors: []string{"女優B"}, Tags: []string{"タグ"},
		DurationMin: 90, Provider: ProviderJavBus,
	}}
	client := NewMetadataClient(map[Provider]any{ProviderDMM: first, ProviderJavBus: second}, nil)
	sources := []lookupSource{
		{id: SourceDmm, provider: ProviderDMM},
		{id: SourceJavBus, provider: ProviderJavBus},
	}
	info, err := client.AggregateResolve(context.Background(), "IPX-228", sources)
	if err != nil {
		t.Fatal(err)
	}
	if first.calls != 1 || second.calls != 1 {
		t.Errorf("calls = %d/%d, want 1/1 (duration was missing)", first.calls, second.calls)
	}
	if info.Title != "first title" {
		t.Errorf("Title = %q, want the higher-priority source", info.Title)
	}
	if info.DurationMin != 90 {
		t.Errorf("DurationMin = %d, want the missing field from the second source", info.DurationMin)
	}
	if !reflect.DeepEqual(info.Actors, []string{"女優A"}) {
		t.Errorf("Actors = %v, want the first list only (no union)", info.Actors)
	}
}

func TestAggregateResolvePrefersJapaneseActorNames(t *testing.T) {
	first := &countingProvider{info: &JavInfo{
		Title: "title", Actors: []string{"安斋拉拉"}, CoverURL: "cover",
		ReleaseUnix: 1700000000, Provider: ProviderJavBus,
	}}
	second := &countingProvider{info: &JavInfo{
		Actors: []string{"安齋らら"}, DurationMin: 100, Provider: ProviderDMM,
	}}
	client := NewMetadataClient(map[Provider]any{ProviderJavBus: first, ProviderDMM: second}, nil)
	sources := []lookupSource{
		{id: SourceJavBus, provider: ProviderJavBus},
		{id: SourceDmm, provider: ProviderDMM},
	}
	info, err := client.AggregateResolve(context.Background(), "SNIS-166", sources)
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(info.Actors, []string{"安齋らら"}) {
		t.Errorf("Actors = %v, want the Japanese spelling", info.Actors)
	}
}

func TestPreferJapaneseNamesKeepsDifferentLists(t *testing.T) {
	current := []string{"女優A", "女優B"}
	incoming := []string{"女優A", "女優B", "女優C"}
	if got := preferJapaneseNames(current, incoming); !reflect.DeepEqual(got, current) {
		t.Errorf("preferJapaneseNames() = %v, want the current list", got)
	}
}
