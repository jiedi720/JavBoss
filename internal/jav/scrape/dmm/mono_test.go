package dmm

import (
	"reflect"
	"testing"
)

func TestMonoCidCandidates(t *testing.T) {
	cases := []struct {
		code string
		want []string
	}{
		// SOD labels are registered with a leading 1 on DMM.
		{"STARS-061", []string{"1stars061", "stars061", "2stars061", "3stars061"}},
		{"SDDE-774", []string{"1sdde774", "sdde774", "2sdde774", "3sdde774"}},
		// Other makers keep the plain label first.
		{"SSIS-001", []string{"ssis001", "1ssis001", "2ssis001", "3ssis001"}},
		{"HMN-929", []string{"hmn929", "1hmn929", "2hmn929", "3hmn929"}},
		// A maker id glued to the label stays part of the label.
		{"259LUXU-1903", []string{"259luxu1903", "1259luxu1903", "2259luxu1903", "3259luxu1903"}},
		// Marketplace ids are never on the DVD shop.
		{"FC2-PPV-1234567", nil},
	}

	for _, tc := range cases {
		t.Run(tc.code, func(t *testing.T) {
			got := monoCidCandidates(tc.code)
			if !reflect.DeepEqual(got, tc.want) {
				t.Fatalf("monoCidCandidates(%q) = %v, want %v", tc.code, got, tc.want)
			}
		})
	}
}

func TestSearchURL(t *testing.T) {
	if got := SearchURL("STARS-061"); got != "https://www.dmm.co.jp/search/=/searchstr=STARS-061/" {
		t.Fatalf("SearchURL = %q", got)
	}
	if got := SearchURL("  "); got != "" {
		t.Fatalf("SearchURL(blank) = %q, want empty", got)
	}
}
