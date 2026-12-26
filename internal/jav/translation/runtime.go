package translation

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"sync/atomic"
	"time"
)

var providerClient atomic.Pointer[Client]

func init() { providerClient.Store(NewClient()) }

// SetHTTPClient configures the transport for future requests and returns the previous one.
// Install it before consumers start; ongoing requests retain their existing client.
func SetHTTPClient(client *http.Client) *http.Client {
	if client == nil {
		client = NewClient().HTTP
	}
	return providerClient.Swap(&Client{HTTP: client}).HTTP
}

func Translate(ctx context.Context, provider string, profile Profile, prompt, title string, override *bool) (string, error) {
	return translateAcrossModels(ctx, provider, profile, func(ctx context.Context, p Profile) (string, error) {
		return providerClient.Load().Translate(ctx, provider, p, prompt, title, override)
	})
}

// TranslateWithLimit is used for long texts (synopses) that need a bigger
// output budget than the default 1024 tokens.
func TranslateWithLimit(ctx context.Context, provider string, profile Profile, prompt, title string, override *bool, maxTokens int) (string, error) {
	return translateAcrossModels(ctx, provider, profile, func(ctx context.Context, p Profile) (string, error) {
		return providerClient.Load().TranslateWithLimit(ctx, provider, p, prompt, title, override, maxTokens)
	})
}

// translateAcrossModels tries every model configured for one provider, so a
// single API key can serve several models and fall through when one fails.
func translateAcrossModels(ctx context.Context, provider string, profile Profile, call func(context.Context, Profile) (string, error)) (string, error) {
	models := profile.ModelList()
	if len(models) <= 1 {
		return call(ctx, profile)
	}
	var lastErr error
	for _, model := range models {
		if err := ctx.Err(); err != nil {
			return "", err
		}
		next := profile
		next.Model = model
		attemptCtx, cancel := context.WithTimeout(ctx, 25*time.Second)
		out, err := call(attemptCtx, next)
		cancel()
		if err == nil && strings.TrimSpace(out) != "" && !isTranslationRefusal(out) {
			return out, nil
		}
		if err == nil {
			if isTranslationRefusal(out) {
				lastErr = errors.New("model refused to translate")
			} else {
				lastErr = errors.New("model returned an empty translation")
			}
		} else {
			lastErr = err
		}
	}
	return "", lastErr
}

func Models(ctx context.Context, provider string, profile Profile) ([]Model, error) {
	return providerClient.Load().Models(ctx, provider, profile)
}
