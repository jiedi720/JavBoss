package translation

import "testing"

func TestDescriptionProvidersOrderAndFallback(t *testing.T) {
	cfg := map[string]string{
		DescriptionProvidersKey: `["deepseek","gemini","deepseek","bogus",""]`,
	}
	got := DescriptionProviders(cfg)
	want := []string{"deepseek", "gemini"}
	if len(got) != len(want) {
		t.Fatalf("chain = %v, want %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("chain[%d] = %q, want %q", i, got[i], want[i])
		}
	}
}

func TestDescriptionProvidersDefaultsToActiveProvider(t *testing.T) {
	cfg := map[string]string{ProviderKey: "kimi"}
	got := DescriptionProviders(cfg)
	if len(got) != 1 || got[0] != "kimi" {
		t.Fatalf("chain = %v, want [kimi]", got)
	}
}

func TestDescriptionModelLabel(t *testing.T) {
	if label := DescriptionModelLabel("deepseek", Profile{Model: "deepseek-chat"}); label != "deepseek-chat" {
		t.Fatalf("label = %q, want deepseek-chat", label)
	}
	if label := DescriptionModelLabel("deepseek", Profile{}); label != "DeepSeek" {
		t.Fatalf("label = %q, want provider display name", label)
	}
}
