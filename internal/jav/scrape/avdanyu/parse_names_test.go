package avdanyu

import (
	"reflect"
	"testing"
)

func TestCollapseCombinedNames(t *testing.T) {
	tests := []struct {
		name  string
		input []string
		want  []string
	}{
		{
			name:  "joined duplicate of two listed actors",
			input: []string{"トイボーイ相沢", "村田謙", "トイボーイ相沢 村田謙"},
			want:  []string{"トイボーイ相沢", "村田謙"},
		},
		{
			name:  "joined duplicate with irregular spacing",
			input: []string{"トイボーイ相沢", "村田謙", "トイボーイ相沢   村田謙"},
			want:  []string{"トイボーイ相沢", "村田謙"},
		},
		{
			name:  "three actors joined in one entry",
			input: []string{"甲", "乙", "丙", "甲 乙 丙"},
			want:  []string{"甲", "乙", "丙"},
		},
		{
			// START-415: a known name glued to a fragment that never appears on
			// its own still has to go.
			name:  "known name joined with an unknown fragment",
			input: []string{"マッスル澤野", "吉村卓", "えりぐち", "マッスル澤野 えりぐち"},
			want:  []string{"マッスル澤野", "吉村卓", "えりぐち"},
		},
		{
			// JUR-568: the leading fragment is a nickname, only the real name is listed.
			name:  "nickname joined with a listed name",
			input: []string{"優生", "早乙女玉三郎", "さんたま 優生"},
			want:  []string{"優生", "早乙女玉三郎"},
		},
		{
			name:  "space inside a real name is kept when parts are not actors",
			input: []string{"トイボーイ 相沢", "村田謙"},
			want:  []string{"トイボーイ 相沢", "村田謙"},
		},
		{
			name:  "only one entry cannot be collapsed",
			input: []string{"トイボーイ相沢 村田謙"},
			want:  []string{"トイボーイ相沢 村田謙"},
		},
		{
			name:  "duplicates removed",
			input: []string{"甲", "甲", " 甲 "},
			want:  []string{"甲"},
		},
		{
			name:  "empty input",
			input: nil,
			want:  []string{},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := CollapseCombinedNames(tt.input)
			if !reflect.DeepEqual(got, tt.want) {
				t.Fatalf("CollapseCombinedNames(%q) = %q, want %q", tt.input, got, tt.want)
			}
		})
	}
}

func TestParseActorsDropsFieldLabelsAndDates(t *testing.T) {
	// Real layout of the MGS entries: the cast label is followed by the date
	// block, which used to leak in as "発売日：2012" plus "01"/"02" after the
	// date was split on "/".
	text := `出演AV男優 ：
花岡じった
&nbsp;
発売日：	2012/02/01
収録時間：	130分
出演者：
朱音ゆい
出演男優： 花岡じった
監督：	—-`

	got := parseActors(text)
	want := []string{"花岡じった"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("parseActors() = %q, want %q", got, want)
	}
}

func TestLooksLikeActorName(t *testing.T) {
	rejected := []string{"", "01", "02", "2012", "発売日： 2012", "発売日", "収録時間", "&nbsp;", "監督"}
	for _, name := range rejected {
		if looksLikeActorName(name) {
			t.Fatalf("looksLikeActorName(%q) = true, want false", name)
		}
	}
	accepted := []string{"花岡じった", "トイボーイ相沢", "村田謙", "Bob Smith", "杏"}
	for _, name := range accepted {
		if !looksLikeActorName(name) {
			t.Fatalf("looksLikeActorName(%q) = false, want true", name)
		}
	}
}

func TestParseActorsKeepsStructuredCastOnly(t *testing.T) {
	// The 出演男優 line repeats the same cast as one space separated run; it must
	// not become an extra "name name name" actor when the block above exists.
	text := `出演AV男優 ：
しみけん
,
イタリアン高橋
,
森林原人
,
花岡じった
&nbsp;
配信開始日：	2016/12/16
商品発売日：	2016/12/16
収録時間：	197分 （HD版：197分）
出演者：
若菜奈央
出演男優：  清水健 イタリアン高橋  花岡じった 森林原人
監督：	マンハッタン木村`

	got := parseActors(text)
	want := []string{"しみけん", "イタリアン高橋", "森林原人", "花岡じった"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("parseActors() = %q, want %q", got, want)
	}
}

func TestParseActorsDropsSearchLink(t *testing.T) {
	// A site search link closes the cast block on some pages ("MGSで検索").
	text := `出演AV男優 ：
ジャイアント廣田
,
セツネヒデユキ
,
南佳也
,
武田大樹
,
羽田貴史
,
黒田悠斗
&nbsp;
MGSで検索
配信開始日：	2021/08/03
商品発売日：	—-`

	got := parseActors(text)
	want := []string{"ジャイアント廣田", "セツネヒデユキ", "南佳也", "武田大樹", "羽田貴史", "黒田悠斗"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("parseActors() = %q, want %q", got, want)
	}
}

func TestParseActorsSplitsSpaceSeparatedRuns(t *testing.T) {
	// Two actors glued into one row must become two entries, not one combined one.
	text := `出演AV男優 ：
大沢真司 黒田将稔
&nbsp;
配信開始日：	2014/02/21
`

	got := parseActors(text)
	want := []string{"大沢真司", "黒田将稔"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("parseActors() = %q, want %q", got, want)
	}
}

func TestParseActorsSplitsFallbackRow(t *testing.T) {
	// Only the 出演男優 row exists on some pages and it holds the whole cast as a
	// space separated run.
	text := `出演男優： 清水健 イタリアン高橋 花岡じった 森林原人
監督：	—- 
`

	got := parseActors(text)
	want := []string{"清水健", "イタリアン高橋", "花岡じった", "森林原人"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("parseActors() = %q, want %q", got, want)
	}
}

func TestParseActorsSplitsKnownNameWithFragment(t *testing.T) {
	text := `出演AV男優 ：
マッスル澤野 えりぐち
&nbsp;
発売日：	2019/01/01
`

	got := parseActors(text)
	want := []string{"マッスル澤野", "えりぐち"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("parseActors() = %q, want %q", got, want)
	}
}
