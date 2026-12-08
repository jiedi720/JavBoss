package mgstage

import (
	"reflect"
	"testing"
)

func TestDetailCandidates(t *testing.T) {
	cases := []struct {
		code string
		want []string
	}{
		// Standard labels use the printed code as is.
		{"ABP-466", []string{"ABP-466"}},
		{"abp-466", []string{"ABP-466"}},
		// Codes stored without the separator get the printed shape first.
		{"ABP466", []string{"ABP-466"}},
		// Amateur labels need the maker number in front.
		{"LUXU-1903", []string{"LUXU-1903", "259LUXU-1903"}},
		{"JAC-068", []string{"JAC-068", "390JAC-068"}},
		{"GANA-2645", []string{"GANA-2645", "200GANA-2645"}},
		// Rare codes keep their suffix.
		{"SCUTE-1200", []string{"SCUTE-1200", "326SCUTE-1200"}},
	}

	for _, tc := range cases {
		t.Run(tc.code, func(t *testing.T) {
			got := DetailCandidates(tc.code)
			if !reflect.DeepEqual(got, tc.want) {
				t.Fatalf("DetailCandidates(%q) = %v, want %v", tc.code, got, tc.want)
			}
		})
	}
}

func TestMgstageSearchURL(t *testing.T) {
	if got := SearchURL("ABP-466"); got != "https://www.mgstage.com/search/cSearch.php?search_word=ABP-466" {
		t.Fatalf("SearchURL = %q", got)
	}
	if got := SearchURL("  "); got != "" {
		t.Fatalf("SearchURL(blank) = %q, want empty", got)
	}
}
