package faleno

import "testing"

func TestNormalizeCode(t *testing.T) {
	cases := []struct {
		in, code, slug string
	}{
		{"FNS-259", "FNS-259", "fns259"},
		{"fns259", "FNS-259", "fns259"},
		{"FSDSS-120", "FSDSS-120", "fsdss120"},
		{"fsdss_120", "FSDSS-120", "fsdss120"},
		{"FCDSS-120", "FCDSS-120", "fcdss120"},
		{"jimmy-014", "JIMMY-014", "jimmy014"},
		{"ABP-466", "ABP-466", "abp466"},
		{"", "", ""},
		{"240101-001", "", ""},
	}
	for _, tc := range cases {
		code, slug := normalizeCode(tc.in)
		if code != tc.code || slug != tc.slug {
			t.Errorf("normalizeCode(%q) = (%q, %q), want (%q, %q)", tc.in, code, slug, tc.code, tc.slug)
		}
	}
}

const samplePage = `<html><head><title>使い捨てないタイプのオナホ 美咲そのか | FALENO</title></head>
<body>
<h1>使い捨てないタイプのオナホ 美咲そのか</h1>
<div class="box_works01_text"><p>あらすじ本文。</p></div>
<a href="https://www.dmm.co.jp/mono/dvd/-/detail/=/cid=1fns259/faleno-001/" target="_blank">FANZAで購入</a>
<div class="box_works01_list clearfix">
<ul>
<li class="clearfix"><span>出演女優</span><p>美咲そのか</p></li>
<li class="clearfix"><span>収録時間</span><p>165分</p></li>
</ul>
<ul>
<li class="clearfix"><span>配信日</span><p>2026/11/23</p></li>
<li class="clearfix"><span>発売日</span><p>2026/12/17</p></li>
</ul>
</div>
</body></html>`

func TestParseDetail(t *testing.T) {
	info := parseDetail([]byte(samplePage), "FNS-259", "fns259")
	if info == nil {
		t.Fatal("parseDetail returned nil")
	}
	if info.Title != "使い捨てないタイプのオナホ" {
		t.Errorf("Title = %q, want headline without performer suffix", info.Title)
	}
	if len(info.Actors) != 1 || info.Actors[0] != "美咲そのか" {
		t.Errorf("Actors = %v, want [美咲そのか]", info.Actors)
	}
	if info.DurationMin != 165 {
		t.Errorf("DurationMin = %d, want 165", info.DurationMin)
	}
	if info.CoverURL != "https://pics.dmm.co.jp/mono/movie/adult/1fns259/1fns259pl.jpg" {
		t.Errorf("CoverURL = %q", info.CoverURL)
	}
	if info.Studio != "FALENO" {
		t.Errorf("Studio = %q, want FALENO", info.Studio)
	}
	// Release uses 発売日 when both dates exist.
	if got := info.ReleaseUnix; got == 0 {
		t.Error("ReleaseUnix = 0, want a parsed date")
	}
}

func TestParseDetailMultipleActresses(t *testing.T) {
	page := `<h1>タイトル</h1><div class="box_works01_list"><li><span>出演女優</span><p>女優A / 女優B、女優C</p></li></div>`
	info := parseDetail([]byte(page), "FNS-001", "fns001")
	if info == nil {
		t.Fatal("parseDetail returned nil")
	}
	want := []string{"女優A", "女優B", "女優C"}
	if len(info.Actors) != len(want) {
		t.Fatalf("Actors = %v, want %v", info.Actors, want)
	}
	for i := range want {
		if info.Actors[i] != want[i] {
			t.Fatalf("Actors = %v, want %v", info.Actors, want)
		}
	}
	// Without a FANZA link the cover falls back to the mono 1-prefix guess.
	if info.CoverURL != "https://pics.dmm.co.jp/mono/movie/adult/1fns001/1fns001pl.jpg" {
		t.Errorf("CoverURL = %q", info.CoverURL)
	}
}

func TestParseDetailRejectsBlockedPage(t *testing.T) {
	page := `<html><head><title>403 Forbidden</title></head><body><h1>403 Forbidden</h1></body></html>`
	if info := parseDetail([]byte(page), "FNS-259", "fns259"); info != nil {
		t.Fatalf("parseDetail() = %+v, want nil for a blocked page", info)
	}
}
