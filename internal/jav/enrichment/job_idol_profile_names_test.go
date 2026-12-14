package enrichment

import (
	"reflect"
	"testing"
)

func TestIdolLookupNamesPrefersJapaneseScript(t *testing.T) {
	for _, tc := range []struct {
		name    string
		primary string
		aliases []string
		want    []string
	}{
		{
			name:    "kana alias first",
			primary: "Misaki Nanami",
			aliases: []string{"みさき", "岬ななみ", "  ", "Yui Hatano"},
			want:    []string{"みさき", "岬ななみ", "Misaki Nanami", "Yui Hatano"},
		},
		{
			name:    "case-insensitive duplicates dropped",
			primary: "Misaki Nanami",
			aliases: []string{"misaki nanami"},
			want:    []string{"Misaki Nanami"},
		},
		{
			name:    "kanji name already preferred",
			primary: "波多野結衣",
			aliases: []string{"Yui Hatano"},
			want:    []string{"波多野結衣", "Yui Hatano"},
		},
		{
			name:    "duplicates and blanks dropped",
			primary: "岬ななみ",
			aliases: []string{"岬ななみ", "", " 岬ななみ "},
			want:    []string{"岬ななみ"},
		},
		{
			name:    "romanized only stays as fallback",
			primary: "",
			aliases: []string{"Yui Hatano"},
			want:    []string{"Yui Hatano"},
		},
		{
			name:    "nothing to look up",
			primary: "",
			aliases: []string{"", "   "},
			want:    nil,
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := idolLookupNames(tc.primary, tc.aliases); !reflect.DeepEqual(got, tc.want) {
				t.Fatalf("idolLookupNames(%q, %v) = %v, want %v", tc.primary, tc.aliases, got, tc.want)
			}
		})
	}
}
