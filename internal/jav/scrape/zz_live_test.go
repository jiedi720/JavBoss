package scrape

import (
	"context"
	"os"
	"testing"
	"time"
)

func TestLiveUncensoredProviders(t *testing.T) {
	if os.Getenv("LIVE_SCRAPE") == "" {
		t.Skip("set LIVE_SCRAPE=1 to hit the network")
	}
	cases := []struct {
		provider Provider
		code     string
	}{
		{ProviderCaribbeancom, "040820-001"},
		{Provider1Pondo, "081811_158"},
		{Provider10Musume, "010116_01"},
	}
	for _, tc := range cases {
		ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
		client := defaultMetadataClient
		impl, err := client.providerFor(tc.provider)
		if err != nil {
			t.Errorf("%s: provider missing: %v", tc.provider, err)
			cancel()
			continue
		}
		lookup, ok := impl.(MovieLookup)
		if !ok {
			t.Errorf("%s: not a movie lookup", tc.provider)
			cancel()
			continue
		}
		info, err := lookup.LookupJavByCode(ctx, tc.code)
		cancel()
		if err != nil {
			t.Errorf("%s %s: %v", tc.provider, tc.code, err)
			continue
		}
		t.Logf("%s %s -> code=%q title=%q actors=%v date=%d dur=%d cover=%q",
			tc.provider, tc.code, info.Code, info.Title, info.Actors, info.ReleaseUnix, info.DurationMin, info.CoverURL)
	}
}
