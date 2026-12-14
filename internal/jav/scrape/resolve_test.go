package scrape

import (
	"context"
	"errors"
	"reflect"
	"strings"
	"sync"
	"testing"

	"javboss/internal/util"
)

func withTestPriority(t *testing.T) {
	t.Helper()
	SetPriorityConfig(map[string]string{
		ConfigKeyForCode(CodeCensored):   "javbus,javdb",
		ConfigKeyForCode(CodeUncensored): "javbus,javdb",
		ConfigKeyForCode(CodeAmateur):    "javbus,javdb",
		ConfigKeyForCode(CodeFC2):        "javbus,javdb",
	})
	t.Cleanup(func() { SetPriorityConfig(nil) })
}

func TestResolveJavByCodesAggregates(t *testing.T) {
	withTestPriority(t)
	client := NewMetadataClient(map[Provider]any{
		ProviderJavBus: movieLookupFunc(func(_ context.Context, code string) (*JavInfo, error) {
			return &JavInfo{Code: code, Provider: ProviderJavBus, Title: "bus title", Tags: []string{"A"}, CoverURL: "bus"}, nil
		}),
		ProviderJavDB: movieLookupFunc(func(_ context.Context, code string) (*JavInfo, error) {
			return &JavInfo{Code: code, Provider: ProviderJavDB, Studio: "db studio", Actors: []string{"X"}, CoverURL: "db"}, nil
		}),
		ProviderAvmoo: movieLookupFunc(func(context.Context, string) (*JavInfo, error) { return nil, ErrNotFound }),
		ProviderAvsox: movieLookupFunc(func(context.Context, string) (*JavInfo, error) { return nil, ErrNotFound }),
	}, nil)
	info, err := client.ResolveJavByCodes(context.Background(), []string{"IPX-228"}, nil)
	if err != nil {
		t.Fatal(err)
	}
	if info.Title != "bus title" || info.Studio != "db studio" {
		t.Fatalf("Title/Studio = %q/%q", info.Title, info.Studio)
	}
	if !reflect.DeepEqual(info.Tags, []string{"A"}) || !reflect.DeepEqual(info.Actors, []string{"X"}) {
		t.Fatalf("Tags/Actors = %v/%v", info.Tags, info.Actors)
	}
	if info.CoverURL != "bus" {
		t.Fatalf("CoverURL = %q, want bus (JavDB fallback)", info.CoverURL)
	}
}

func TestResolveJavByCodesAdvancesOnNotFound(t *testing.T) {
	withTestPriority(t)
	client := NewMetadataClient(map[Provider]any{
		ProviderJavBus: movieLookupFunc(func(context.Context, string) (*JavInfo, error) { return nil, ErrNotFound }),
		ProviderJavDB: movieLookupFunc(func(_ context.Context, code string) (*JavInfo, error) {
			if code != "SECOND-002" {
				return nil, ErrNotFound
			}
			return &JavInfo{Code: code, Provider: ProviderJavDB, Title: "second code"}, nil
		}),
		ProviderAvmoo: movieLookupFunc(func(context.Context, string) (*JavInfo, error) { return nil, ErrNotFound }),
		ProviderAvsox: movieLookupFunc(func(context.Context, string) (*JavInfo, error) { return nil, ErrNotFound }),
	}, nil)
	info, err := client.ResolveJavByCodes(context.Background(), []string{"FIRST-001", "SECOND-002"}, nil)
	if err != nil {
		t.Fatal(err)
	}
	if info == nil || info.Title != "second code" || info.Code != "SECOND-002" {
		t.Fatalf("info = %+v", info)
	}
}

func TestResolveJavByCodesRetainsFailures(t *testing.T) {
	withTestPriority(t)
	requestErr := errors.New("request failed")
	client := NewMetadataClient(map[Provider]any{
		ProviderJavBus: movieLookupFunc(func(context.Context, string) (*JavInfo, error) { return nil, requestErr }),
		ProviderJavDB:  movieLookupFunc(func(context.Context, string) (*JavInfo, error) { return nil, ErrNotFound }),
		ProviderAvmoo:  movieLookupFunc(func(context.Context, string) (*JavInfo, error) { return nil, ErrNotFound }),
		ProviderAvsox:  movieLookupFunc(func(context.Context, string) (*JavInfo, error) { return nil, ErrNotFound }),
	}, nil)
	info, err := client.ResolveJavByCodes(context.Background(), []string{"IPX-228"}, nil)
	if info != nil {
		t.Fatalf("info = %+v", info)
	}
	if !errors.Is(err, requestErr) || errors.Is(err, ErrNotFound) {
		t.Fatalf("err = %v, want retained request failure", err)
	}
	if !strings.Contains(err.Error(), "source=javbus") {
		t.Fatalf("err = %v, want source context", err)
	}
}

func TestResolveJavByCodesAllNotFound(t *testing.T) {
	withTestPriority(t)
	client := NewMetadataClient(map[Provider]any{
		ProviderJavBus:    movieLookupFunc(func(context.Context, string) (*JavInfo, error) { return nil, ErrNotFound }),
		ProviderJavDB:     movieLookupFunc(func(context.Context, string) (*JavInfo, error) { return nil, ErrNotFound }),
		ProviderAvmoo:     movieLookupFunc(func(context.Context, string) (*JavInfo, error) { return nil, ErrNotFound }),
		ProviderAvsox:     movieLookupFunc(func(context.Context, string) (*JavInfo, error) { return nil, ErrNotFound }),
		ProviderDMM:       movieLookupFunc(func(context.Context, string) (*JavInfo, error) { return nil, ErrNotFound }),
		ProviderMgstage:   movieLookupFunc(func(context.Context, string) (*JavInfo, error) { return nil, ErrNotFound }),
		ProviderJav321:    movieLookupFunc(func(context.Context, string) (*JavInfo, error) { return nil, ErrNotFound }),
		ProviderFreeJavBT: movieLookupFunc(func(context.Context, string) (*JavInfo, error) { return nil, ErrNotFound }),
	}, nil)
	info, err := client.ResolveJavByCodes(context.Background(), []string{"IPX-228"}, nil)
	if info != nil || !errors.Is(err, ErrNotFound) {
		t.Fatalf("result = %+v, %v", info, err)
	}
}

func TestResolveJavByCodesEmptyCandidates(t *testing.T) {
	client := NewMetadataClient(map[Provider]any{}, nil)
	info, err := client.ResolveJavByCodes(context.Background(), nil, nil)
	if info != nil || !errors.Is(err, ErrNotFound) {
		t.Fatalf("result = %+v, %v; want not found", info, err)
	}
}

func TestResolveJavByCodesUncensoredCandidatesOnly(t *testing.T) {
	want := &JavInfo{Code: "123456_001", Provider: ProviderAvsox}
	client := NewMetadataClient(map[Provider]any{
		ProviderAvsox: movieLookupFunc(func(_ context.Context, code string) (*JavInfo, error) {
			if code != want.Code {
				t.Fatalf("code = %q, want %q", code, want.Code)
			}
			return want, nil
		}),
	}, nil)
	info, err := client.ResolveJavByCodes(context.Background(), nil, []string{want.Code})
	// Resolution now goes through the aggregator, which returns its own merged
	// record, so compare what was resolved instead of the provider's object.
	if err != nil || info == nil || info.Code != want.Code || info.Provider != want.Provider {
		t.Fatalf("result = %+v, %v; want uncensored metadata", info, err)
	}
}

func TestResolveJavByCodesCancellation(t *testing.T) {
	withTestPriority(t)
	for _, tc := range []struct {
		name   string
		before bool
	}{
		{name: "already cancelled", before: true},
		{name: "cancelled during lookup"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			if tc.before {
				cancel()
			}
			var mu sync.Mutex
			calls := 0
			provider := movieLookupFunc(func(got context.Context, _ string) (*JavInfo, error) {
				mu.Lock()
				calls++
				mu.Unlock()
				cancel()
				return nil, got.Err()
			})
			client := NewMetadataClient(map[Provider]any{
				ProviderJavBus: provider,
				ProviderJavDB:  provider,
				ProviderAvmoo:  provider,
				ProviderAvsox:  provider,
			}, nil)
			info, err := client.ResolveJavByCodes(ctx, []string{"IPX-228"}, nil)
			if info != nil || !errors.Is(err, context.Canceled) {
				t.Fatalf("result = %+v, %v; want cancellation", info, err)
			}
			mu.Lock()
			defer mu.Unlock()
			if tc.before && calls != 0 {
				t.Fatalf("lookup calls = %d, want 0", calls)
			}
		})
	}
}

func TestProvidersForCode(t *testing.T) {
	tests := []struct {
		name string
		code string
		want []Provider
	}{
		{
			name: "gana uses javmenu then javbus",
			code: "gana-1234",
			want: []Provider{ProviderJavMenu, ProviderJavBus},
		},
		{
			name: "stars uses javbus then avmoo",
			code: " STARS-001 ",
			want: []Provider{ProviderJavBus, ProviderAvmoo},
		},
		{
			name: "ap uses avmoo",
			code: "ap-001",
			want: []Provider{ProviderAvmoo},
		},
		{
			name: "other uses javbus then javdb",
			code: "IPX-228",
			want: []Provider{ProviderJavBus, ProviderJavDB},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := providersForCode(tt.code)
			if !reflect.DeepEqual(got, tt.want) {
				t.Fatalf("providersForCode(%q) = %#v, want %#v", tt.code, got, tt.want)
			}
		})
	}
}

func TestResolveJavCandidatesWalksGroupsInOrder(t *testing.T) {
	withTestPriority(t)
	var mu sync.Mutex
	var codes []string
	record := func(code string) {
		mu.Lock()
		codes = append(codes, code)
		mu.Unlock()
	}
	// Only the FC2 candidate answers; the censored and uncensored groups must be
	// walked first and give up before it is asked.
	lookup := movieLookupFunc(func(_ context.Context, code string) (*JavInfo, error) {
		record(code)
		if strings.HasPrefix(code, "FC2-PPV-") {
			return &JavInfo{Code: code, Provider: ProviderJavBus, Title: "fc2 title"}, nil
		}
		return nil, ErrNotFound
	})
	client := NewMetadataClient(map[Provider]any{
		ProviderJavBus: lookup,
		ProviderJavDB:  lookup,
	}, nil)
	info, err := client.ResolveJavCandidates(context.Background(), util.JavCodeCandidates{
		Censored:   []string{"IPX-228"},
		Uncensored: []string{"030919_047"},
		FC2:        []string{"FC2-PPV-1234567"},
	})
	if err != nil || info == nil || info.Code != "FC2-PPV-1234567" {
		t.Fatalf("result = %+v, %v; want the FC2 candidate", info, err)
	}
	mu.Lock()
	defer mu.Unlock()
	if len(codes) == 0 || codes[0] != "IPX-228" {
		t.Fatalf("lookup order = %v, want censored candidate first", codes)
	}
	if last := codes[len(codes)-1]; last != "FC2-PPV-1234567" {
		t.Fatalf("lookup order = %v, want the FC2 candidate last", codes)
	}
}

// TestResolveJavCandidatesCensoredUsesConfiguredPriority pins that the censored
// group follows the runtime source priority (DMM first when configured first)
// instead of the hard-coded provider list upstream uses.
func TestResolveJavCandidatesCensoredUsesConfiguredPriority(t *testing.T) {
	for _, tc := range []struct {
		name     string
		priority string
		want     Provider
	}{
		{name: "dmm configured first", priority: "dmm,javbus", want: ProviderDMM},
		{name: "javbus configured first", priority: "javbus,dmm", want: ProviderJavBus},
	} {
		t.Run(tc.name, func(t *testing.T) {
			SetPriorityConfig(map[string]string{ConfigKeyForCode(CodeCensored): tc.priority})
			t.Cleanup(func() { SetPriorityConfig(nil) })

			var mu sync.Mutex
			var order []Provider
			record := func(p Provider) movieLookupFunc {
				return func(_ context.Context, code string) (*JavInfo, error) {
					mu.Lock()
					order = append(order, p)
					mu.Unlock()
					return &JavInfo{Code: code, Provider: p, Title: p.String() + " title"}, nil
				}
			}
			client := NewMetadataClient(map[Provider]any{
				ProviderDMM:    record(ProviderDMM),
				ProviderJavBus: record(ProviderJavBus),
			}, nil)
			info, err := client.ResolveJavCandidates(context.Background(), util.JavCodeCandidates{
				Censored: []string{"IPX-228"},
			})
			if err != nil || info == nil {
				t.Fatalf("result = %+v, %v", info, err)
			}
			if info.Provider != tc.want {
				t.Fatalf("provider = %s, want %s", info.Provider, tc.want)
			}
			mu.Lock()
			defer mu.Unlock()
			if len(order) == 0 || order[0] != tc.want {
				t.Fatalf("lookup order = %v, want %s first", order, tc.want)
			}
		})
	}
}

// TestResolveJavCandidatesFC2UsesFC2Priority keeps the FC2 group on the FC2
// source list: the censored sources must not be asked for the PPV number.
func TestResolveJavCandidatesFC2UsesFC2Priority(t *testing.T) {
	SetPriorityConfig(map[string]string{
		ConfigKeyForCode(CodeCensored): "javbus",
		ConfigKeyForCode(CodeFC2):      "avsox",
	})
	t.Cleanup(func() { SetPriorityConfig(nil) })

	var mu sync.Mutex
	var asked []string
	client := NewMetadataClient(map[Provider]any{
		ProviderJavBus: movieLookupFunc(func(context.Context, string) (*JavInfo, error) {
			t.Error("censored source queried for an FC2 candidate")
			return nil, ErrNotFound
		}),
		ProviderAvsox: movieLookupFunc(func(_ context.Context, code string) (*JavInfo, error) {
			mu.Lock()
			asked = append(asked, code)
			mu.Unlock()
			return &JavInfo{Code: code, Provider: ProviderAvsox, Title: "fc2 title"}, nil
		}),
	}, nil)
	info, err := client.ResolveJavCandidates(context.Background(), util.JavCodeCandidates{
		FC2: []string{"FC2-PPV-1234567"},
	})
	if err != nil || info == nil || info.Provider != ProviderAvsox {
		t.Fatalf("result = %+v, %v; want avsox", info, err)
	}
	mu.Lock()
	defer mu.Unlock()
	if len(asked) == 0 || asked[0] != "FC2-PPV-1234567" {
		t.Fatalf("avsox codes = %v, want the FC2 code", asked)
	}
}

func TestResolveJavCandidatesQueriesSharedCodeOnce(t *testing.T) {
	withTestPriority(t)
	var mu sync.Mutex
	perCode := make(map[string]int)
	lookup := movieLookupFunc(func(_ context.Context, code string) (*JavInfo, error) {
		mu.Lock()
		perCode[code]++
		mu.Unlock()
		return nil, ErrNotFound
	})
	client := NewMetadataClient(map[Provider]any{
		ProviderJavBus: lookup,
		ProviderJavDB:  lookup,
	}, nil)
	// IPX-228 matches both extraction rules; it belongs to the censored group and
	// must not be queried a second time as an uncensored candidate.
	candidates := util.JavCodeCandidates{
		Censored:   []string{"IPX-228"},
		Uncensored: []string{"ipx-228"},
	}
	if _, err := client.ResolveJavCandidates(context.Background(), candidates); !errors.Is(err, ErrNotFound) {
		t.Fatalf("err = %v, want ErrNotFound", err)
	}
	mu.Lock()
	defer mu.Unlock()
	if got := perCode["IPX-228"]; got != 2 {
		t.Fatalf("IPX-228 queried %d times, want one per configured source (2)", got)
	}
}

func TestResolveJavCandidatesEmpty(t *testing.T) {
	client := NewMetadataClient(map[Provider]any{}, nil)
	info, err := client.ResolveJavCandidates(context.Background(), util.JavCodeCandidates{})
	if info != nil || !errors.Is(err, ErrNotFound) {
		t.Fatalf("result = %+v, %v; want not found", info, err)
	}
}
