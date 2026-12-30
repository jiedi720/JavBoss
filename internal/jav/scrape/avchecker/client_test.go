package avchecker

import (
	"strings"
	"testing"
)

func TestParseWorkPage(t *testing.T) {
	html := `<html><head>
		<meta name="description" content="ABP-551の作品情報。出演男優: ウルフ田中・森林原人。2017年1月6日配信。">
		</head><body>
		<div class="avc-workhead">
			<img src="https://image.mgstage.com/images/prestige/abp/551/pb_e_abp-551.jpg">
			<span class="avc-workhead__hinban">ABP-551</span>
			<p class="avc-workhead__title" role="heading" aria-level="1">園田みおん なまなかだし 14</p>
		</div>
		<ul class="avc-spec">
			<li><span>配信開始</span>2017年1月6日</li>
			<li><span>収録時間</span>180分</li>
			<li><span>メーカー</span><a href="https://av-checker.com/maker/x/">プレステージ</a></li>
			<li><span>シリーズ</span><a href="https://av-checker.com/series/x/">なまなかだし</a></li>
		</ul>
		<a href="https://av-checker.com/actress/sonodamion/">56園田みおん50作品</a>
		<a href="https://av-checker.com/actor/wolf/">60ウルフ田中2,840作品</a>
		<a href="https://av-checker.com/actor/genjin/">59森林原人3,311作品</a>
		<a href="https://av-checker.com/genre/3p/">3P</a>
		<a href="https://av-checker.com/genre/中出し/">中出し</a>
		</body></html>`
	info, err := ParseWorkPage(html, "ABP-551")
	if err != nil {
		t.Fatal(err)
	}
	if info.Code != "ABP-551" || info.Title != "園田みおん なまなかだし 14" {
		t.Fatalf("unexpected code/title: %q / %q", info.Code, info.Title)
	}
	if info.DurationMin != 180 || info.ReleaseUnix == 0 {
		t.Fatalf("unexpected duration/release: %d / %d", info.DurationMin, info.ReleaseUnix)
	}
	if info.Studio != "プレステージ" || info.Series != "なまなかだし" {
		t.Fatalf("unexpected studio/series: %q / %q", info.Studio, info.Series)
	}
	if strings.Join(info.Actors, ",") != "園田みおん" {
		t.Fatalf("unexpected actresses: %v", info.Actors)
	}
	if strings.Join(info.MaleActors, ",") != "ウルフ田中,森林原人" {
		t.Fatalf("unexpected male actors: %v", info.MaleActors)
	}
	if strings.Join(info.Tags, ",") != "3P,中出し" {
		t.Fatalf("unexpected tags: %v", info.Tags)
	}
	if !strings.HasPrefix(info.CoverURL, "https://image.mgstage.com/") {
		t.Fatalf("unexpected cover: %q", info.CoverURL)
	}
}
