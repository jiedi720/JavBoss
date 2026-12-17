package avdanyu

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

// flareSolverrFetch asks a FlareSolverr service to open the page and hand it
// back, so avdanyu can be read without a local browser.
const flareSolverrURLEnv = "AVDANYU_FLARESOLVERR"
const flareSolverrProxyEnv = "AVDANYU_FLARESOLVERR_PROXY"

// Cloudflare 持续验证失败时，连续失败到阈值就熔断一段时间，避免后台任务
// 反复拉起挑战浏览器、把 FlareSolverr 的 chromium 留在空转。
const (
	flareSolverrFailureThreshold = 2
	flareSolverrCooldown         = time.Hour
	flareSolverrDefaultTimeout   = 45 * time.Second
)

// ErrCircuitOpen reports that avdanyu lookups are paused after repeated
// FlareSolverr failures.
var ErrCircuitOpen = errors.New("avdanyu: 抓取服务连续失败，熔断暂停中")

var (
	flareSolverrMu  sync.Mutex
	flareBreakerMu  sync.Mutex
	flareFailStreak int
	flareOpenUntil  time.Time
)

func flareCircuitOpen() bool {
	flareBreakerMu.Lock()
	defer flareBreakerMu.Unlock()
	if flareOpenUntil.IsZero() {
		return false
	}
	if time.Now().Before(flareOpenUntil) {
		return true
	}
	// 冷却结束，允许下一次试探。
	flareOpenUntil = time.Time{}
	flareFailStreak = 0
	return false
}

// CircuitOpen reports whether the avdanyu FlareSolverr path is cooling down.
func CircuitOpen() bool { return flareCircuitOpen() }

func flareRecordFailure() {
	flareBreakerMu.Lock()
	defer flareBreakerMu.Unlock()
	flareFailStreak++
	if flareFailStreak >= flareSolverrFailureThreshold {
		flareOpenUntil = time.Now().Add(flareSolverrCooldown)
	}
}

func flareRecordSuccess() {
	flareBreakerMu.Lock()
	defer flareBreakerMu.Unlock()
	flareFailStreak = 0
	flareOpenUntil = time.Time{}
}

type flareSolverrRequest struct {
	Cmd        string             `json:"cmd"`
	URL        string             `json:"url"`
	MaxTimeout int                `json:"maxTimeout"`
	Proxy      *flareSolverrProxy `json:"proxy,omitempty"`
}

type flareSolverrProxy struct {
	URL string `json:"url"`
}

type flareSolverrSolution struct {
	Status   int    `json:"status"`
	Response string `json:"response"`
}

type flareSolverrResponse struct {
	Status   string                `json:"status"`
	Message  string                `json:"message"`
	Solution *flareSolverrSolution `json:"solution"`
}

// flareSolverrBase returns the configured service address, or "" when unused.
func flareSolverrBase() string {
	return strings.TrimSpace(os.Getenv(flareSolverrURLEnv))
}

// fetchThroughFlareSolverr renders targetURL through FlareSolverr. Requests are
// serialized, use a short timeout and never keep a persistent browser session;
// consecutive failures trip a circuit breaker so a blocked Cloudflare challenge
// cannot keep spawning chromium and stalling background enrichment.
func fetchThroughFlareSolverr(ctx context.Context, base, targetURL string, timeout time.Duration) (string, error) {
	if base == "" {
		return "", ErrUnavailable
	}
	if timeout <= 0 || timeout > flareSolverrDefaultTimeout {
		timeout = flareSolverrDefaultTimeout
	}
	if flareCircuitOpen() {
		return "", ErrCircuitOpen
	}
	flareSolverrMu.Lock()
	defer flareSolverrMu.Unlock()
	if flareCircuitOpen() {
		return "", ErrCircuitOpen
	}
	html, err := fetchThroughFlareSolverrOnce(ctx, base, targetURL, timeout)
	if err != nil {
		if ctx.Err() == nil {
			flareRecordFailure()
		}
		return "", err
	}
	flareRecordSuccess()
	return html, nil
}

func fetchThroughFlareSolverrOnce(ctx context.Context, base, targetURL string, timeout time.Duration) (string, error) {
	payload := flareSolverrRequest{
		Cmd:        "request.get",
		URL:        targetURL,
		MaxTimeout: int(timeout / time.Millisecond),
	}
	if proxy := strings.TrimSpace(os.Getenv(flareSolverrProxyEnv)); proxy != "" {
		payload.Proxy = &flareSolverrProxy{URL: proxy}
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return "", fmt.Errorf("avdanyu: encode flaresolverr request: %w", err)
	}

	// The service enforces maxTimeout itself; leave headroom for the round trip.
	client := &http.Client{Timeout: timeout + 15*time.Second}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, strings.TrimRight(base, "/")+"/v1", bytes.NewReader(body))
	if err != nil {
		return "", fmt.Errorf("avdanyu: build flaresolverr request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")

	resp, err := client.Do(req)
	if err != nil {
		return "", fmt.Errorf("avdanyu: flaresolverr request: %w", err)
	}
	defer func() { _ = resp.Body.Close() }()

	raw, err := io.ReadAll(io.LimitReader(resp.Body, 32<<20))
	if err != nil {
		return "", fmt.Errorf("avdanyu: read flaresolverr body: %w", err)
	}
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("avdanyu: flaresolverr status %d: %s", resp.StatusCode, truncate(string(raw), 300))
	}

	var out flareSolverrResponse
	if err := json.Unmarshal(raw, &out); err != nil {
		return "", fmt.Errorf("avdanyu: decode flaresolverr response: %w", err)
	}
	if out.Status != "ok" || out.Solution == nil || out.Solution.Response == "" {
		return "", fmt.Errorf("avdanyu: flaresolverr %s: %s", out.Status, truncate(out.Message, 200))
	}
	return out.Solution.Response, nil
}

func truncate(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n]
}

// Configured reports whether the site can be reached at all — either through the
// local browser helper or a FlareSolverr endpoint.
func Configured(client *Client) bool {
	if client != nil && client.Available() {
		return true
	}
	return flareSolverrBase() != ""
}

// FetchHTMLViaFlareSolverr renders any page through the shared FlareSolverr
// service. Other providers use it when their own HTTP stack is fingerprinted
// away by the site.
func FetchHTMLViaFlareSolverr(ctx context.Context, targetURL string, timeout time.Duration) (string, error) {
	base := flareSolverrBase()
	if base == "" {
		return "", ErrUnavailable
	}
	return fetchThroughFlareSolverr(ctx, base, targetURL, timeout)
}
