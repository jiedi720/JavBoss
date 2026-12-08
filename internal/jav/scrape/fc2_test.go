package scrape

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"

	"javboss/internal/util"
)

func TestResolveFC2UsesAvsox(t *testing.T) {
	providers := make(map[Provider]any)
	for _, provider := range []Provider{ProviderJavDBAPI, ProviderJavDB, ProviderJavBus} {
		providers[provider] = movieLookupFunc(func(context.Context, string) (*JavInfo, error) {
			t.Errorf("FC2 lookup unexpectedly called %s", provider)
			return nil, ErrNotFound
		})
	}
}

func TestResolveFC2ProviderFallback(t *testing.T) {
	for _, tc := range []struct {
		name        string
		apiErr      error
		wantResult  Provider
		wantQueried []Provider
	}{
		{"api hit", nil, ProviderJavDBAPI, []Provider{ProviderJavDBAPI, ProviderAvsox}},
		{"api miss", ErrNotFound, ProviderAvsox, []Provider{ProviderJavDBAPI, ProviderAvsox}},
		{"api failure", errors.New("request failed"), ProviderAvsox, []Provider{ProviderJavDBAPI, ProviderAvsox}},
	} {
		for _, forced := range []bool{false, true} {
			t.Run(fmt.Sprintf("%s/forced=%t", tc.name, forced), func(t *testing.T) {
				queried := make(map[Provider]bool)
				var mu sync.Mutex
				client := NewMetadataClient(map[Provider]any{
					ProviderJavDBAPI: movieLookupFunc(func(_ context.Context, code string) (*JavInfo, error) {
						mu.Lock()
						queried[ProviderJavDBAPI] = true
						mu.Unlock()
						if code != "FC2-PPV-1234567" {
							t.Fatalf("API input = %q", code)
						}
						if tc.apiErr != nil {
							return nil, tc.apiErr
						}
						return &JavInfo{Code: code, Provider: ProviderJavDBAPI}, nil
					}),
					ProviderAvsox: movieLookupFunc(func(_ context.Context, code string) (*JavInfo, error) {
						mu.Lock()
						queried[ProviderAvsox] = true
						mu.Unlock()
						if code != "FC2-PPV-1234567" {
							t.Fatalf("Avsox input = %q", code)
						}
						return &JavInfo{Code: code, Provider: ProviderAvsox}, nil
					}),
				}, nil)
				filename := "FC2PPV-1234567.mp4"
				codes := util.ExtractCodeFromName(filename)
				uncensoredCodes := util.ExtractUncensoredCodesFromName(filename)
				if forced {
					codes = []string{"FC2-PPV-1234567"}
					uncensoredCodes = codes
				}
				info, err := client.ResolveJavByCodes(context.Background(), codes, uncensoredCodes)
				if err != nil || info == nil || info.Code != "FC2-PPV-1234567" || info.Provider != tc.wantResult {
					t.Fatalf("result = %+v, %v; want provider %s", info, err, tc.wantResult)
				}
				for _, p := range tc.wantQueried {
					mu.Lock()
					got := queried[p]
					mu.Unlock()
					if !got {
						t.Errorf("provider %s was not queried", p)
					}
				}
			})
		}
	}
}
