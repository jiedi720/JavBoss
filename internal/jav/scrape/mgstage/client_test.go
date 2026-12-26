package mgstage

import (
	"strings"
	"testing"
)

func TestParseDetailFullIntroduction(t *testing.T) {
	// Real markup from 390JAC-232: nested <p> inside <p class="txt introduction">
	// makes goquery's .introduction empty, so the full text must come from #introduction dd.
	body := `<html><head>
<meta property="og:title" content="「【ドM号泣アクメ】セフレの品格。気の強いバリキャリの本当の顔。G乳マゾちゃん。26歳、海外ブランドバイヤー。」：MGS動画＜プレステージ グループ＞アダルト動画配信サイト">
<meta name="Description" content="MGS動画：「【ドM号泣アクメ】セフレの品格。気の強いバリキャリの本当の顔。G乳マゾちゃん。26歳、海外ブランドバイヤー。」の商品詳細ページです。サンプル視聴、動画の購入はこちらからどうぞ！" />
</head><body>
<table><tr><th>品番</th><td>390JAC-232</td></tr></table>
<dl id="introduction">
            <dt>商品紹介</dt>
            <dd>
                <p class="txt introduction"><p>自慢のセフレを紹介します。まだ26歳ながら、世界各国を飛び回る海外ブランドバイヤー。気の強いバリキャリ美女。<br>普段の彼女はいつも上から目線で俺の事も容赦無く見下す。――でも、二人きりの時だけは別。<br><br>彼女のニット越しに主張するデッカい乳を見ていると、<br><br>「そんなジロジロ見られてたら、我慢できないじゃん。……ほら、いつもの、スイッチ入れてよ」<br><br>彼女の頬を軽く叩く。軽い合図ひとつで、勝気な顔は崩れ、息を乱しながら目に涙を浮かべる。<br>強がりな女は消え、ビンタ一つで理性がぶっ飛ぶドM女へと“変身”する。<br><br>膝を擦り合わせて、股に力を入れたまま、「どうしようもない女で、ごめんなさい…」<br>とカメラの前で自分の本性を晒すのが、たまらなく気持ちいいらしい。<br><br>チ●ポが見えないぐらい喉の奥まで押し込まれ、涙と涎でぐちゃぐちゃになりながらも一生懸命しゃぶりつく。<br><br>「お願いします、生チンポ奥まで入れてください…」中に入れた瞬間、下品な声で喘ぎまくる。<br>ケツを突きだしながら「もっと…もっと…もっとください …」<br>希望に応えて、ケツを叩きながら腰を激しく打ち付けると嬉しそうにアヘアヘイキまくる。<br><br>「お願いします、男の汁全部欲しいです…」俺専用の雑魚ま●こにたっぷり中出し。<br><br>誰にも見せなかった本性を、ここでは俺にだけ全部見せる。仕事では世界を飛び回るキャリアウーマン、プライベートではビンタ一つで崩れ落ちる性欲だらけのセフレ、G乳マゾちゃん。<br>この夜も彼女は、何度も何度もご褒美をねだりながら、溜め込んでいたものを全部吐き出すまで、俺に縋りついてくるのだった。</p></p>
                <p class="more" id="introduction_all">
                    <a href="#">…すべてを見る</a>
                </p>
            </dd>
        </dl>
</body></html>`
	info := parseDetail([]byte(body), "390JAC-232")
	if info == nil {
		t.Fatalf("parseDetail returned nil")
	}
	desc := info.Description
	if !strings.HasPrefix(desc, "自慢のセフレを紹介します。") {
		t.Fatalf("description missing real intro start: %q", desc[:min(80, len(desc))])
	}
	if !strings.Contains(desc, "俺に縋りついてくるのだった。") {
		t.Fatalf("description missing real intro ending (len=%d): %q", len(desc), desc[len(desc)-120:])
	}
	if strings.Contains(desc, "…すべてを見る") || strings.Contains(desc, "MGS動画：「") {
		t.Fatalf("description still contains expander or SEO fallback: %q", desc[:min(120, len(desc))])
	}
	if len(desc) < 300 {
		t.Fatalf("description too short: %d chars", len(desc))
	}
	t.Logf("parsed description length=%d, lines=%d", len(desc), strings.Count(desc, "\n")+1)
}
