package avdanyu

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"time"
)

// flareSolverrFetch asks a FlareSolverr service to open the page and hand back
// the rendered HTML, so avdanyu can be read without a local browser.
const flareSolverrURLEnv = "AVDANYU_FLARESOLVERR"
const flareSolverrProxyEnv = "AVDANYU_FLARESOLVERR_PROXY"

// flareSolverrSession keeps the Cloudflare clearance cookie between calls; the
// first request may take a while, later ones reuse the session.
const flareSolverrSession = "javboss_avdanyu"

type flareSolverrRequest struct {
	Cmd        string             `json:"cmd"`
	URL        string             `json:"url"`
	MaxTimeout int                `json:"maxTimeout"`
	Session    string             `json:"session,omitempty"`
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

// fetchThroughFlareSolverr renders targetURL through FlareSolverr.
func fetchThroughFlareSolverr(ctx context.Context, base, targetURL string, timeout time.Duration) (string, error) {
	if base == "" {
		return "", ErrUnavailable
	}
	if timeout <= 0 {
		timeout = 120 * time.Second
	}
	// Cloudflare sometimes needs the challenge re-solved, and the service may
	// be busy with another client; one retry with a fresh page load fixes most
	// of those without bothering the caller.
	html, err := fetchThroughFlareSolverrOnce(ctx, base, targetURL, timeout)
	if err == nil {
		return html, nil
	}
	if ctx.Err() != nil {
		return "", err
	}
	select {
	case <-ctx.Done():
		return "", err
	case <-time.After(3 * time.Second):
	}
	html, retryErr := fetchThroughFlareSolverrOnce(ctx, base, targetURL, timeout)
	if retryErr == nil {
		return html, nil
	}
	return "", retryErr
}

func fetchThroughFlareSolverrOnce(ctx context.Context, base, targetURL string, timeout time.Duration) (string, error) {

	payload := flareSolverrRequest{
		Cmd:        "request.get",
		URL:        targetURL,
		MaxTimeout: int(timeout / time.Millisecond),
		Session:    flareSolverrSession,
	}
	if proxy := strings.TrimSpace(os.Getenv(flareSolverrProxyEnv)); proxy != "" {
		payload.Proxy = &flareSolverrProxy{URL: proxy}
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return "", fmt.Errorf("avdanyu: encode flaresolverr request: %w", err)
	}

	// The service enforces maxTimeout itself; leave headroom for the round trip.
	client := &http.Client{Timeout: timeout + 45*time.Second}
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
