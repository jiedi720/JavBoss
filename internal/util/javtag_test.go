package util

import (
	"reflect"
	"testing"
)

func TestNormalizeJavTagName(t *testing.T) {
	cases := []struct {
		in   string
		want string
		keep bool
	}{
		{"無碼破解", "", false},
		{"无码破解 1080p", "", false},
		{"無修正", "無修正", true},
		{"無碼", "無修正", true},
		{"無碼中出", "無修正中出", true},
		{"3P、4P", "3P・4P", true},
		{"3P,4P", "3P・4P", true},
		{"3P／4P", "3P・4P", true},
		{"3P・4P", "3P・4P", true},
		{"  単體作品 ", "単體作品", true},
		{"", "", false},
	}
	for _, tc := range cases {
		got, keep := NormalizeJavTagName(tc.in)
		if keep != tc.keep || got != tc.want {
			t.Errorf("NormalizeJavTagName(%q) = (%q, %v), want (%q, %v)", tc.in, got, keep, tc.want, tc.keep)
		}
	}
}

func TestNormalizeJavTagNamesMergesDuplicateSpellings(t *testing.T) {
	got := NormalizeJavTagNames([]string{"3P・4P", "3P、4P", "無碼破解", "OL", "OL"})
	want := []string{"3P・4P", "OL"}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("NormalizeJavTagNames() = %v, want %v", got, want)
	}
}
