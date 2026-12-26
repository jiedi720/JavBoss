package translation

import (
	"context"
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
	"time"

	"javboss/internal/common/logging"
)

const (
	DescriptionEnabledKey   = "jav_description_translation_enabled"
	DescriptionAutoKey      = "jav_description_translation_auto_enabled"
	DescriptionProvidersKey = "jav_description_translation_providers"
	DescriptionPromptKey    = "jav_description_translation_prompt"
	// DescriptionMinRatingKey is the lowest star rating that is translated
	// automatically; 0 means every rated title.
	DescriptionMinRatingKey = "jav_description_translation_min_rating"
)

// DefaultDescriptionPrompt keeps the synopsis structure (line breaks, honourifics)
// while producing readable Chinese; providers are asked for the translation only.
const DefaultDescriptionPrompt = `你是专业的日语到简体中文翻译。把用户给出的作品简介翻译成通顺、自然的简体中文。要求：
1. 只输出译文，不要添加标题、解释、注释或引号；
2. 保留原文的换行与段落结构；
3. 人名、番号、片商名保持原样，必要时可保留日文原名；
4. 不要删减或概括内容，逐句如实翻译。`

// DescriptionEnabled reports whether synopsis translation is switched on.
func DescriptionEnabled(cfg map[string]string) bool {
	enabled, _ := strconv.ParseBool(cfg[DescriptionEnabledKey])
	return enabled
}

// DescriptionMinRating returns the automatic-translation star threshold.
func DescriptionMinRating(cfg map[string]string) int {
	rating, err := strconv.Atoi(strings.TrimSpace(cfg[DescriptionMinRatingKey]))
	if err != nil || rating < 0 {
		return 2
	}
	if rating > 5 {
		return 5
	}
	return rating
}

// DescriptionAutoEnabled reports whether the detail page may translate on open.
func DescriptionAutoEnabled(cfg map[string]string) bool {
	enabled, _ := strconv.ParseBool(cfg[DescriptionAutoKey])
	return enabled
}

// DescriptionPrompt returns the configured prompt or the built-in default.
func DescriptionPrompt(cfg map[string]string) string {
	if prompt := strings.TrimSpace(cfg[DescriptionPromptKey]); prompt != "" {
		return prompt
	}
	return DefaultDescriptionPrompt
}

// DescriptionProviders returns the ordered provider fallback chain. Unknown or
// duplicate ids are dropped; an empty chain falls back to the active provider so
// existing single-provider setups keep working.
func DescriptionProviders(cfg map[string]string) []string {
	var raw []string
	if value := strings.TrimSpace(cfg[DescriptionProvidersKey]); value != "" {
		_ = json.Unmarshal([]byte(value), &raw)
	}
	chain := make([]string, 0, len(raw))
	seen := make(map[string]bool, len(raw))
	for _, id := range raw {
		id = strings.TrimSpace(id)
		if id == "" || seen[id] {
			continue
		}
		if _, ok := LookupProvider(id); !ok {
			continue
		}
		seen[id] = true
		chain = append(chain, id)
	}
	if len(chain) == 0 {
		chain = append(chain, ActiveProvider(cfg))
	}
	return chain
}

// TranslateDescription tries each configured provider from top to bottom and
// returns the first successful translation together with the model label that
// should be shown to the user. Provider failures (quota, auth, network) simply
// move on to the next entry; providers with several models try them in order.
func TranslateDescription(ctx context.Context, cfg map[string]string, text string) (string, string, error) {
	chain := DescriptionProviders(cfg)
	profiles := LoadProfiles(cfg)
	plans := make([]descriptionPlan, 0, len(chain))
	for _, provider := range chain {
		plans = append(plans, descriptionPlan{provider: provider, models: profiles[provider].ModelList()})
	}
	return translateDescriptionPlans(ctx, cfg, text, plans)
}

// TranslateDescriptionWithProvider translates using exactly one provider.
func TranslateDescriptionWithProvider(ctx context.Context, cfg map[string]string, text, provider string) (string, string, error) {
	provider = strings.TrimSpace(provider)
	if _, ok := LookupProvider(provider); !ok {
		return "", "", fmt.Errorf("unknown translation provider %q", provider)
	}
	profile := LoadProfiles(cfg)[provider]
	return translateDescriptionPlans(ctx, cfg, text, []descriptionPlan{{provider: provider, models: profile.ModelList()}})
}

// TranslateDescriptionWithModel pins both the provider and one specific model.
func TranslateDescriptionWithModel(ctx context.Context, cfg map[string]string, text, provider, model string) (string, string, error) {
	provider = strings.TrimSpace(provider)
	model = strings.TrimSpace(model)
	if _, ok := LookupProvider(provider); !ok {
		return "", "", fmt.Errorf("unknown translation provider %q", provider)
	}
	return translateDescriptionPlans(ctx, cfg, text, []descriptionPlan{{provider: provider, models: []string{model}}})
}

type descriptionPlan struct {
	provider string
	models   []string
}

func translateDescriptionPlans(ctx context.Context, cfg map[string]string, text string, plans []descriptionPlan) (string, string, error) {
	source := strings.TrimSpace(text)
	if source == "" {
		return "", "", fmt.Errorf("description is empty")
	}
	profiles := LoadProfiles(cfg)
	prompt := DescriptionPrompt(cfg)
	var lastErr error
	for _, plan := range plans {
		profile := profiles[plan.provider]
		if err := profile.Validate(plan.provider); err != nil {
			lastErr = err
			continue
		}
		if strings.TrimSpace(profile.APIKey) == "" && !IsCustom(plan.provider) {
			lastErr = fmt.Errorf("provider %s has no API key", plan.provider)
			continue
		}
		models := plan.models
		if len(models) == 0 {
			models = []string{profile.Model}
		}
		for _, model := range models {
			if err := ctx.Err(); err != nil {
				return "", "", err
			}
			next := profile
			next.Model = model
			next.Models = nil
			// A dead or rate-limited model must fail fast so the next one gets a turn;
			// 2000 output tokens fits the longest synopsis without truncating.
			attemptCtx, attemptCancel := context.WithTimeout(ctx, 25*time.Second)
			attemptCtx, used := WithUsedModel(attemptCtx)
			translated, err := TranslateWithLimit(attemptCtx, plan.provider, next, prompt, source, nil, 2000)
			attemptCancel()
			if err != nil {
				logging.Error("description translation provider=%s model=%s failed: %v", plan.provider, model, err)
				lastErr = err
				continue
			}
			if strings.TrimSpace(translated) == "" {
				lastErr = fmt.Errorf("provider %s returned an empty translation", plan.provider)
				continue
			}
			if isTranslationRefusal(translated) {
				logging.Error("description translation provider=%s model=%s returned a refusal, trying next model", plan.provider, model)
				lastErr = fmt.Errorf("provider %s model %s refused to translate", plan.provider, model)
				continue
			}
			label := DescriptionModelLabel(plan.provider, next)
			// "auto" is a router: report the model it actually ran.
			if strings.EqualFold(strings.TrimSpace(next.Model), "auto") {
				if actual := used.Model(); actual != "" {
					label = actual
				}
			}
			return strings.TrimSpace(translated), label, nil
		}
	}
	if lastErr == nil {
		lastErr = fmt.Errorf("no translation provider configured")
	}
	return "", "", lastErr
}

// DescriptionModelLabel is what the small "translated by …" note renders.
func DescriptionModelLabel(provider string, profile Profile) string {
	if model := strings.TrimSpace(profile.Model); model != "" {
		return model
	}
	if p, ok := LookupProvider(provider); ok && strings.TrimSpace(p.Name) != "" {
		return p.Name
	}
	return provider
}
