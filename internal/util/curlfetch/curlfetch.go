// Package curlfetch shells out to a static curl binary to fetch pages whose
// TLS fingerprint Cloudflare rejects from Go's own stack. The binary path comes
// from JAVBOSS_CURL (default /app/bin/curl); when it is missing, callers fall
// back to their normal HTTP path.
package curlfetch

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"strings"
	"time"
)

const defaultUA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
	"(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

func binary() string {
	if path := strings.TrimSpace(os.Getenv("JAVBOSS_CURL")); path != "" {
		return path
	}
	return "/app/bin/curl"
}

// Available reports whether the helper binary can be executed.
func Available() bool {
	path := binary()
	info, err := os.Stat(path)
	if err != nil || info.IsDir() {
		return false
	}
	return info.Mode()&0o111 != 0
}

// Fetch returns the response body and status code of a GET request.
func Fetch(ctx context.Context, target string) ([]byte, int, error) {
	if !Available() {
		return nil, 0, fmt.Errorf("curlfetch: helper not available")
	}
	ctx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()

	args := []string{"-sS", "-L", "--max-time", "40"}
	// Cloudflare answers 403 to the NAS's direct egress; the configured proxy
	// reaches the sites normally.
	if proxy := strings.TrimSpace(os.Getenv("JAVBOSS_CURL_PROXY")); proxy != "" {
		args = append(args, "-x", proxy)
	}
	args = append(args,
		"-A", defaultUA,
		"-H", "Accept-Language: ja,en;q=0.8",
		"-H", "Accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
		"-w", "\n__STATUS__%{http_code}",
		target,
	)
	cmd := exec.CommandContext(ctx, binary(), args...)
	out, err := cmd.Output()
	if err != nil && len(out) == 0 {
		return nil, 0, fmt.Errorf("curlfetch: %w", err)
	}
	body := out
	status := 0
	if idx := strings.LastIndex(string(out), "\n__STATUS__"); idx >= 0 {
		fmt.Sscanf(string(out[idx+1:]), "__STATUS__%d", &status)
		body = out[:idx]
	}
	return body, status, nil
}
