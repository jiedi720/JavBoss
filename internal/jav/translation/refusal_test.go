package translation

import (
	"context"
	"strings"
	"testing"
)

func TestIsTranslationRefusal(t *testing.T) {
	refusals := []string{
		"抱歉，我无法满足此请求。",
		"很抱歉，我无法协助这个请求",
		"对不起，我无法提供此类内容",
		"我不能提供该翻译",
		"作为 AI 语言模型，我不能协助",
		"I'm sorry, I can't help with that.",
		"I’m sorry, but I can’t help with that.",
		"As an AI language model, I cannot fulfill this request.",
	}
	for _, s := range refusals {
		if !isTranslationRefusal(s) {
			t.Errorf("expected refusal: %q", s)
		}
	}
	normal := []string{
		"自慢のセフレを紹介します。まだ26歳ながら、世界各国を飛び回る海外ブランドバイヤー。",
		"她无法抑制自己的叫声，不断索求更多。",
		"「我无法满足你」他低声说道，随后转身离开。",
		"抱歉，刚才没听清，能再说一遍吗？",
		strings.Repeat("这是一段很长的正常译文，", 12) + "无法满足此请求。",
	}
	for _, s := range normal {
		if isTranslationRefusal(s) {
			t.Errorf("false positive on normal translation: %q", s)
		}
	}
}

func TestTranslateAcrossModelsFallsBackOnRefusal(t *testing.T) {
	profile := Profile{Model: "refusing-model", Models: []string{"refusing-model", "working-model"}}
	var tried []string
	out, err := translateAcrossModels(context.Background(), "custom3", profile,
		func(_ context.Context, p Profile) (string, error) {
			tried = append(tried, p.Model)
			if p.Model == "refusing-model" {
				return "抱歉，我无法满足此请求。", nil
			}
			return "她无法抑制自己的叫声。", nil
		})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(tried) != 2 || tried[0] != "refusing-model" || tried[1] != "working-model" {
		t.Fatalf("expected fallback to working-model, tried=%v", tried)
	}
	if out != "她无法抑制自己的叫声。" {
		t.Fatalf("unexpected translation: %q", out)
	}
}
