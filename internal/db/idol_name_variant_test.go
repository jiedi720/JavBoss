package db

import "testing"

func TestNamesLookLikeSamePerson(t *testing.T) {
	same := [][2]string{
		{"紗々原ゆり", "纱々原ゆり"},
		{"桜空もも", "桜空モモ"},
	}
	for _, pair := range same {
		if !namesLookLikeSamePerson(pair[0], pair[1]) {
			t.Fatalf("%q vs %q = false, want true", pair[0], pair[1])
		}
	}
	different := [][2]string{
		{"田中瞳", "田中ひかり"},
		{"安齋らら", "安齋ゆり"},
		{"宇都宮しをん", "安齋らら"},
		{"桜空もも", "桜空"},
		{"安齋らら", "安斋拉拉"},
	}
	for _, pair := range different {
		if namesLookLikeSamePerson(pair[0], pair[1]) {
			t.Fatalf("%q vs %q = true, want false", pair[0], pair[1])
		}
	}
}
