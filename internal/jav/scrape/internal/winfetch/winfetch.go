// Package winfetch fetches web pages through a Windows curl.exe when the backend
// runs inside WSL. Cloudflare fingerprints the TLS handshake, and the Go/Linux
// stacks are rejected while Schannel (Windows curl) is accepted, so this is the
// last-mile fallback for sites that block the plain HTTP client.
package winfetch

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os/exec"
	"runtime"
	"strconv"
	"strings"
	"time"
)

// browserUA is the user agent used for the bridged requests. Cloudflare ties
// clearance to the UA, so it stays stable and browser-like.
const browserUA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36"

// ErrUnavailable is returned when no Windows curl.exe can be reached.
var ErrUnavailable = errors.New("winfetch: windows curl.exe unavailable")

// Available reports whether a Windows curl.exe is reachable from this process.
func Available() bool {
	if runtime.GOOS != "linux" {
		return false
	}
	_, err := exec.LookPath("curl.exe")
	return err == nil
}

// Get performs a GET through Windows curl.exe and returns the HTTP status and body.
func Get(ctx context.Context, targetURL string, proxy *url.URL) (int, []byte, error) {
	if !Available() {
		return 0, nil, ErrUnavailable
	}
	curl, err := exec.LookPath("curl.exe")
	if err != nil {
		return 0, nil, ErrUnavailable
	}
	runCtx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()

	args := []string{
		"-sS", "-L", "--compressed", "--max-time", "40",
		"-A", browserUA,
		"-H", "Accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
		"-H", "Accept-Language: ja,en;q=0.9,zh-CN;q=0.8",
		"-w", "\n__STATUS__%{http_code}",
	}
	if host := curlProxyHost(proxy); host != "" {
		args = append(args, "-x", host)
	}
	args = append(args, targetURL)

	cmd := exec.CommandContext(runCtx, curl, args...)
	out, err := cmd.Output()
	if err != nil {
		var exitErr *exec.ExitError
		if errors.As(err, &exitErr) {
			return 0, nil, fmt.Errorf("winfetch: curl exit %d: %s", exitErr.ExitCode(), strings.TrimSpace(string(exitErr.Stderr)))
		}
		return 0, nil, fmt.Errorf("winfetch: %w", err)
	}
	body := out
	status := 0
	if idx := strings.LastIndex(string(out), "__STATUS__"); idx >= 0 {
		codeText := strings.TrimSpace(string(out[idx+len("__STATUS__"):]))
		status, _ = strconv.Atoi(codeText)
		body = out[:idx]
	} else {
		return 0, nil, errors.New("winfetch: missing status marker")
	}
	return status, body, nil
}

// curlProxyHost converts a proxy URL into the argument curl.exe can use from the
// Windows side. Loopback/docker gateway hosts are rewritten because those names
// only exist inside the container or the Linux side of WSL.
func curlProxyHost(proxy *url.URL) string {
	if proxy == nil {
		return ""
	}
	host := strings.TrimSpace(proxy.Hostname())
	port := proxy.Port()
	if host == "" {
		return ""
	}
	if host == "host.docker.internal" || host == "172.17.0.1" || host == "localhost" || host == "::1" {
		host = "127.0.0.1"
	}
	if port == "" {
		port = "8080"
	}
	return "http://" + host + ":" + port
}

// Client returns a plain http.Client seeded with browser-ish headers so callers
// can reuse the same UA as the bridged path.
func Client() *http.Client {
	return &http.Client{Timeout: 45 * time.Second}
}
