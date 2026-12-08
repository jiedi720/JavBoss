package translation

import (
	"context"
	"encoding/json"
	"strings"
	"sync"
)

type usedModelKey struct{}

// UsedModel collects the provider's own model name for one translation call so
// a router alias such as "auto" can be reported with the model it really ran.
type UsedModel struct {
	mu    sync.Mutex
	model string
}

// WithUsedModel returns a context that captures the upstream model name.
func WithUsedModel(ctx context.Context) (context.Context, *UsedModel) {
	used := &UsedModel{}
	return context.WithValue(ctx, usedModelKey{}, used), used
}

// Model returns the recorded upstream model with any vendor prefix removed.
func (u *UsedModel) Model() string {
	u.mu.Lock()
	defer u.mu.Unlock()
	model := strings.TrimSpace(u.model)
	if index := strings.LastIndex(model, "/"); index >= 0 && index+1 < len(model) {
		model = model[index+1:]
	}
	return model
}

func (u *UsedModel) set(model string) {
	model = strings.TrimSpace(model)
	if model == "" {
		return
	}
	u.mu.Lock()
	u.model = model
	u.mu.Unlock()
}

func (u *UsedModel) record(data []byte) {
	var meta struct {
		Model string `json:"model"`
	}
	if err := json.Unmarshal(data, &meta); err != nil {
		return
	}
	model := strings.TrimSpace(meta.Model)
	if model == "" {
		return
	}
	u.mu.Lock()
	u.model = model
	u.mu.Unlock()
}
