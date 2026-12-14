package scrape

import (
	"context"
	"fmt"
	"testing"

	"javboss/internal/jav/scrape/jphoo"
	"javboss/internal/util"
)

// A JPHoo cooldown must not end the FC2 walk: the next configured source is
// still asked and can supply the record.
func TestResolveCandidatesFC2ContinuesAfterJPHooCooldown(t *testing.T) {
	SetPriorityConfig(map[string]string{ConfigKeyForCode(CodeFC2): "jphoo,avsox"})
	t.Cleanup(func() { SetPriorityConfig(nil) })
	var calls []Provider
	client := NewMetadataClient(map[Provider]any{
		ProviderJPHoo: movieLookupFunc(func(context.Context, string) (*JavInfo, error) {
			calls = append(calls, ProviderJPHoo)
			return nil, fmt.Errorf("jphoo lookup: %w until 2026-12-14T07:00:00Z", jphoo.ErrCooldown)
		}),
		ProviderAvsox: movieLookupFunc(func(_ context.Context, code string) (*JavInfo, error) {
			calls = append(calls, ProviderAvsox)
			return &JavInfo{Code: code, Provider: ProviderAvsox, Title: "avsox fc2"}, nil
		}),
	}, nil)

	info, err := client.ResolveJavCandidates(context.Background(), util.JavCodeCandidates{
		FC2: []string{"FC2-PPV-4810487"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if info.Provider != ProviderAvsox || info.Code != "FC2-PPV-4810487" {
		t.Fatalf("resolved %+v, want the avsox result", info)
	}
	if len(calls) != 2 || calls[0] != ProviderJPHoo || calls[1] != ProviderAvsox {
		t.Fatalf("calls = %v, want jphoo then avsox", calls)
	}
}

func uncensoredFlag(value bool) *bool { return &value }

// A censored candidate whose record is marked uncensored must not be accepted
// for the censored group; the next candidate still wins.
func TestResolveCandidatesSkipsUncensoredRecordInCensoredGroup(t *testing.T) {
	withTestPriority(t)
	client := NewMetadataClient(map[Provider]any{
		ProviderJavBus: movieLookupFunc(func(_ context.Context, code string) (*JavInfo, error) {
			switch code {
			case "IPX-228":
				return &JavInfo{Code: code, Provider: ProviderJavBus, Title: "leaked copy", IsUncensored: uncensoredFlag(true)}, nil
			case "ABC-123":
				return &JavInfo{Code: code, Provider: ProviderJavBus, Title: "censored title", IsUncensored: uncensoredFlag(false)}, nil
			}
			return nil, ErrNotFound
		}),
		ProviderJavDB: movieLookupFunc(func(context.Context, string) (*JavInfo, error) { return nil, ErrNotFound }),
	}, nil)

	info, err := client.ResolveJavCandidates(context.Background(), util.JavCodeCandidates{
		Censored: []string{"IPX-228", "ABC-123"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if info.Code != "ABC-123" || info.Title != "censored title" {
		t.Fatalf("resolved %+v, want the next censored candidate", info)
	}
}

// The filter is limited to censored-shaped codes: an uncensored or FC2 record
// that a source flags as uncensored is still a hit for its own group.
func TestResolveCandidatesKeepsUncensoredRecordsOutsideCensoredGroup(t *testing.T) {
	withTestPriority(t)
	client := NewMetadataClient(map[Provider]any{
		ProviderJavBus: movieLookupFunc(func(_ context.Context, code string) (*JavInfo, error) {
			return &JavInfo{Code: code, Provider: ProviderJavBus, Title: code, IsUncensored: uncensoredFlag(true)}, nil
		}),
		ProviderJavDB: movieLookupFunc(func(context.Context, string) (*JavInfo, error) { return nil, ErrNotFound }),
	}, nil)

	info, err := client.ResolveJavCandidates(context.Background(), util.JavCodeCandidates{
		Uncensored: []string{"010122_001"},
		FC2:        []string{"FC2-PPV-1234567"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if info.Code != "010122_001" {
		t.Fatalf("resolved %+v, want the uncensored candidate", info)
	}

	// The FC2 category's default priority has no javbus, so JavDB stands in for
	// "a source answered" here.
	fc2Client := NewMetadataClient(map[Provider]any{
		ProviderJavBus: movieLookupFunc(func(context.Context, string) (*JavInfo, error) { return nil, ErrNotFound }),
		ProviderJavDB: movieLookupFunc(func(_ context.Context, code string) (*JavInfo, error) {
			return &JavInfo{Code: code, Provider: ProviderJavDB, Title: code, IsUncensored: uncensoredFlag(true)}, nil
		}),
	}, nil)
	info, err = fc2Client.ResolveJavCandidates(context.Background(), util.JavCodeCandidates{
		FC2: []string{"FC2-PPV-1234567"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if info.Code != "FC2-PPV-1234567" {
		t.Fatalf("resolved %+v, want the FC2 candidate", info)
	}
}

// A censored record that a source reports as uncensored may still be listed in
// the uncensored candidates: the dedupe must let that group try it again.
func TestResolveCandidatesRetriesSkippedCodeInUncensoredGroup(t *testing.T) {
	withTestPriority(t)
	client := NewMetadataClient(map[Provider]any{
		ProviderJavBus: movieLookupFunc(func(_ context.Context, code string) (*JavInfo, error) {
			return &JavInfo{Code: code, Provider: ProviderJavBus, Title: "uncensored cut", IsUncensored: uncensoredFlag(true)}, nil
		}),
		ProviderJavDB: movieLookupFunc(func(context.Context, string) (*JavInfo, error) { return nil, ErrNotFound }),
	}, nil)

	info, err := client.ResolveJavCandidates(context.Background(), util.JavCodeCandidates{
		Censored:   []string{"IPX-228"},
		Uncensored: []string{"IPX-228"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if info.Code != "IPX-228" || info.Title != "uncensored cut" {
		t.Fatalf("resolved %+v, want the uncensored group result", info)
	}
}

// A censored code with no uncensored flag (or a false one) is accepted, so the
// filter cannot drop ordinary censored hits.
func TestResolveCandidatesKeepsCensoredRecords(t *testing.T) {
	withTestPriority(t)
	for _, flag := range []*bool{nil, uncensoredFlag(false)} {
		client := NewMetadataClient(map[Provider]any{
			ProviderJavBus: movieLookupFunc(func(_ context.Context, code string) (*JavInfo, error) {
				return &JavInfo{Code: code, Provider: ProviderJavBus, Title: "censored title", IsUncensored: flag}, nil
			}),
			ProviderJavDB: movieLookupFunc(func(context.Context, string) (*JavInfo, error) { return nil, ErrNotFound }),
		}, nil)
		info, err := client.ResolveJavCandidates(context.Background(), util.JavCodeCandidates{Censored: []string{"IPX-228"}})
		if err != nil {
			t.Fatal(err)
		}
		if info.Code != "IPX-228" {
			t.Fatalf("resolved %+v, want the censored candidate", info)
		}
	}
}

// The legacy two-list entry point keeps resolving FC2 codes handed to it as
// censored candidates: they are classified as FC2, so the censored filter does
// not apply and the record comes back from the first group.
func TestResolveJavByCodesKeepsLegacyFC2Candidates(t *testing.T) {
	withTestPriority(t)
	client := NewMetadataClient(map[Provider]any{
		ProviderJavBus: movieLookupFunc(func(context.Context, string) (*JavInfo, error) { return nil, ErrNotFound }),
		ProviderJavDB: movieLookupFunc(func(_ context.Context, code string) (*JavInfo, error) {
			return &JavInfo{Code: code, Provider: ProviderJavDB, Title: "fc2 title", IsUncensored: uncensoredFlag(true)}, nil
		}),
	}, nil)

	info, err := client.ResolveJavByCodes(context.Background(), []string{"FC2-PPV-1234567"}, []string{"FC2-PPV-1234567"})
	if err != nil {
		t.Fatal(err)
	}
	if info.Code != "FC2-PPV-1234567" {
		t.Fatalf("resolved %+v, want the FC2 candidate", info)
	}
}
