package translation

import "strings"

// isTranslationRefusal reports whether an upstream model returned a safety or
// policy refusal instead of an actual translation. Such replies must not be
// stored as "AI 中文译文"; they should trigger the next model in the chain.
func isTranslationRefusal(text string) bool {
	s := strings.TrimSpace(text)
	if s == "" {
		return false
	}
	// Normalize curly quotes and full-width punctuation so variants like
	// "I’m sorry, but I can’t help with that." match the same rules.
	s = strings.NewReplacer(
		"’", "'", "‘", "'", "“", "\"", "”", "\"",
		"，", ",", "。", ".", "！", "!", "？", "?",
	).Replace(s)
	lower := strings.ToLower(s)
	prefixes := []string{
		"抱歉，我无法", "抱歉,我无法", "很抱歉，我无法", "很抱歉,我无法",
		"对不起，我无法", "对不起,我无法", "抱歉，我不能", "抱歉,我不能",
		"很抱歉，我不能", "很抱歉,我不能",
		"我无法满足", "我无法协助", "我不能提供", "我无法提供此",
		"作为 ai", "作为ai", "作为人工智能", "作为语言模型",
		"i'm sorry, i can't", "i am sorry, i can't", "i'm sorry, i cannot",
		"i'm sorry, but i can't", "i'm sorry, but i cannot",
		"i cannot fulfill", "i can't fulfill", "i can't assist", "i cannot assist",
		"i'm unable to", "as an ai", "sorry, i cannot", "sorry, i can't",
	}
	for _, prefix := range prefixes {
		if strings.HasPrefix(lower, prefix) {
			return true
		}
	}
	// Short policy boilerplate not captured by an opener.
	if len([]rune(s)) <= 120 {
		for _, phrase := range []string{
			"无法满足此请求", "无法协助此请求", "违反内容政策", "违反安全政策",
			"violates our policy", "content policy", "safety policy",
		} {
			if strings.Contains(lower, phrase) {
				return true
			}
		}
	}
	return false
}
