package avbase

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"
)

// The AVBase site is protected by Cloudflare. When the regular HTTP/curl paths
// are blocked, a FlareSolverr service (a headless browser with a remote API)
// can render the talent page for us. Configuration falls back to the shared
// AVDANYU_FLARESOLVERR settings already present in most deployments.

var errFlareSolverrUnavailable = errors.New("avbase: flaresolverr is not configured")

const (
	avbaseFlareSolverrTimeout   = 60 * time.Second
	avbaseFlareFailureThreshold = 2
	avbaseFlareCooldown         = time.Hour
)

var (
	avbaseFlareMu      sync.Mutex
	avbaseFlareBreaker sync.Mutex
	avbaseFlareFails   int
	avbaseFlareOpen    time.Time
)

func avbaseFlareSolverrEnv(keys ...string) string {
	for _, key := range keys {
		if value := strings.TrimSpace(os.Getenv(key)); value != "" {
			return value
		}
	}
	return ""
}

func avbaseFlareURL() string {
	return avbaseFlareSolverrEnv("AVBASE_FLARESOLVERR", "AVDANYU_FLARESOLVERR")
}

func avbaseFlareProxy() string {
	return avbaseFlareSolverrEnv("AVBASE_FLARESOLVERR_PROXY", "AVDANYU_FLARESOLVERR_PROXY")
}

func avbaseFlareCircuitOpen() bool {
	avbaseFlareBreaker.Lock()
	defer avbaseFlareBreaker.Unlock()
	if avbaseFlareOpen.IsZero() {
		return false
	}
	if time.Now().Before(avbaseFlareOpen) {
		return true
	}
	avbaseFlareOpen = time.Time{}
	avbaseFlareFails = 0
	return false
}

func avbaseFlareRecordFailure() {
	avbaseFlareBreaker.Lock()
	defer avbaseFlareBreaker.Unlock()
	avbaseFlareFails++
	if avbaseFlareFails >= avbaseFlareFailureThreshold {
		avbaseFlareOpen = time.Now().Add(avbaseFlareCooldown)
	}
}

func avbaseFlareRecordSuccess() {
	avbaseFlareBreaker.Lock()
	defer avbaseFlareBreaker.Unlock()
	avbaseFlareFails = 0
	avbaseFlareOpen = time.Time{}
}

type avbaseFlareRequest struct {
	Cmd        string                `json:"cmd"`
	URL        string                `json:"url"`
	MaxTimeout int                   `json:"maxTimeout"`
	Proxy      *avbaseFlareProxySpec `json:"proxy,omitempty"`
}

type avbaseFlareProxySpec struct {
	URL string `json:"url"`
}

type avbaseFlareSolution struct {
	Status   int    `json:"status"`
	Response string `json:"response"`
}

type avbaseFlareResponse struct {
	Status   string               `json:"status"`
	Message  string               `json:"message"`
	Solution *avbaseFlareSolution `json:"solution"`
}

func fetchAVBaseViaFlareSolverr(ctx context.Context, targetURL string) ([]byte, error) {
	base := avbaseFlareURL()
	if base == "" {
		return nil, errFlareSolverrUnavailable
	}
	if avbaseFlareCircuitOpen() {
		return nil, fmt.Errorf("avbase: 抓取服务连续失败，熔断暂停中")
	}
	avbaseFlareMu.Lock()
	defer avbaseFlareMu.Unlock()
	if avbaseFlareCircuitOpen() {
		return nil, fmt.Errorf("avbase: 抓取服务连续失败，熔断暂停中")
	}

	payload := avbaseFlareRequest{
		Cmd:        "request.get",
		URL:        targetURL,
		MaxTimeout: int(avbaseFlareSolverrTimeout / time.Millisecond),
	}
	if proxy := avbaseFlareProxy(); proxy != "" {
		payload.Proxy = &avbaseFlareProxySpec{URL: proxy}
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return nil, fmt.Errorf("avbase: encode flaresolverr request: %w", err)
	}
	client := &http.Client{Timeout: avbaseFlareSolverrTimeout + 15*time.Second}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, strings.TrimRight(base, "/")+"/v1", bytes.NewReader(body))
	if err != nil {
		return nil, fmt.Errorf("avbase: build flaresolverr request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		if ctx.Err() == nil {
			avbaseFlareRecordFailure()
		}
		return nil, fmt.Errorf("avbase: flaresolverr request: %w", err)
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 32<<20))
	if err != nil {
		if ctx.Err() == nil {
			avbaseFlareRecordFailure()
		}
		return nil, fmt.Errorf("avbase: read flaresolverr body: %w", err)
	}
	if resp.StatusCode != http.StatusOK {
		avbaseFlareRecordFailure()
		return nil, fmt.Errorf("avbase: flaresolverr status %d: %s", resp.StatusCode, truncateText(string(raw), 300))
	}
	var out avbaseFlareResponse
	if err := json.Unmarshal(raw, &out); err != nil {
		avbaseFlareRecordFailure()
		return nil, fmt.Errorf("avbase: decode flaresolverr response: %w", err)
	}
	if out.Status != "ok" || out.Solution == nil || out.Solution.Response == "" {
		avbaseFlareRecordFailure()
		return nil, fmt.Errorf("avbase: flaresolverr %s: %s", out.Status, truncateText(out.Message, 200))
	}
	avbaseFlareRecordSuccess()
	return []byte(out.Solution.Response), nil
}

func truncateText(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n]
}
