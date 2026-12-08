// Package avbase implements actress profile lookup from avbase.net's public
// talent pages. The site is protected by Cloudflare, so the page fetch is
// delegated to a locally running Chromium/Brave debugging endpoint via the
// bundled fetch.mjs helper.
package avbase

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"time"

	"javboss/internal/jav/scrape/internal/parseutil"
	"javboss/internal/jav/scrape/metadata"
	"javboss/internal/util"
)

// ErrUnavailable is returned when the local browser helper cannot be used.
var ErrUnavailable = errors.New("avbase: local browser helper unavailable")

// Profile is the raw profile shape produced by fetch.mjs.
type Profile struct {
	JapaneseName string `json:"japanese_name"`
	BirthDate    string `json:"birth_date"`
	Height       string `json:"height"`
	Size         string `json:"size"`
	Birthplace   string `json:"birthplace"`
	ProfileURL   string `json:"profile_url"`
}

// Result is the raw result produced by fetch.mjs.
type Result struct {
	Name    string   `json:"name"`
	Profile *Profile `json:"profile"`
	Title   string   `json:"title"`
	Error   string   `json:"error"`
	Message string   `json:"message"`
}

// Client runs the bundled Node helper against a local Chromium/Brave CDP endpoint.
type Client struct {
	ScriptPath  string
	localScript string
	CDPBase     string
	NodeBin     string
	Timeout     time.Duration
	httpClient  *http.Client
}

var (
	avbaseBustPattern  = regexp.MustCompile(`(?i)B\s*(\d{2,3})`)
	avbaseCupPattern   = regexp.MustCompile(`(?i)B\s*\d{2,3}\s*\(\s*([A-Z])\s*\)`)
	avbaseWaistPattern = regexp.MustCompile(`(?i)W\s*(\d{2,3})`)
	avbaseHipsPattern  = regexp.MustCompile(`(?i)H\s*(\d{2,3})`)
)

// New builds a client. The CDP endpoint can be overridden with the AVBASE_CDP
// environment variable; the default matches the local Brave setup.
func New() *Client {
	cdp := strings.TrimSpace(os.Getenv("AVBASE_CDP"))
	if cdp == "" {
		cdp = "http://127.0.0.1:9222"
	}
	script := strings.TrimSpace(os.Getenv("AVBASE_SCRIPT"))
	node := strings.TrimSpace(os.Getenv("AVBASE_NODE"))
	if node == "" {
		// The dev backend runs inside WSL while the browser/Node live on Windows.
		// WSL interop exposes Windows executables as *.exe on the Linux PATH.
		if runtime.GOOS == "linux" {
			node = "node.exe"
		} else {
			node = "node"
		}
	}
	if script == "" {
		_, thisFile, _, ok := runtime.Caller(0)
		if ok {
			script = filepath.Join(filepath.Dir(thisFile), "fetch.mjs")
		}
	}
	localScript := script
	// runtime.Caller inside WSL returns a /mnt/<drive>/... path, but the
	// Windows Node process needs a native drive path.
	if runtime.GOOS == "linux" {
		script = toWindowsPath(script)
	}
	return &Client{ScriptPath: script, localScript: localScript, CDPBase: cdp, NodeBin: node, Timeout: 60 * time.Second, httpClient: util.NewDefaultHTTPClient()}
}

// toWindowsPath converts a WSL mount path (/mnt/e/foo) to a Windows path (E:\foo).
func toWindowsPath(p string) string {
	if len(p) >= 7 && strings.HasPrefix(p, "/mnt/") && p[6] == '/' {
		drive := p[5]
		if (drive >= 'a' && drive <= 'z') || (drive >= 'A' && drive <= 'Z') {
			return strings.ToUpper(string(drive)) + ":" + strings.ReplaceAll(p[6:], "/", "\\")
		}
	}
	return p
}

func (c *Client) helperPath() string {
	if c.localScript != "" {
		return c.localScript
	}
	return c.ScriptPath
}

// Available reports whether the client can attempt a lookup. Plain HTTP is
// tried before the browser helper, so a missing browser is not fatal.
func (c *Client) Available() bool {
	return c != nil
}

// OriginURL identifies the origin used for availability checks.
func (c *Client) OriginURL() string { return "https://www.avbase.net" }

// LookupActressByName resolves an actress name to a profile. Plain HTTP and the
// Windows curl bridge are tried first because they need no browser; the CDP
// helper stays as the last resort for stricter Cloudflare challenges.
func (c *Client) LookupActressByName(ctx context.Context, name string) (*metadata.ActressInfo, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return nil, metadata.ErrNotFound
	}
	httpInfo, httpErr := c.lookupViaHTTP(ctx, name)
	if httpErr == nil {
		return httpInfo, nil
	}
	if errors.Is(httpErr, metadata.ErrNotFound) {
		return nil, metadata.ErrNotFound
	}
	result, err := c.run(ctx, name)
	if err != nil {
		return nil, fmt.Errorf("%w (http: %v)", err, httpErr)
	}
	if result.Error == "not_found" {
		return nil, metadata.ErrNotFound
	}
	if result.Profile == nil {
		return nil, metadata.ErrNotFound
	}
	return toActressInfo(result.Profile), nil
}

// run executes fetch.mjs and decodes its JSON output.
func (c *Client) run(ctx context.Context, name string) (*Result, error) {
	if c == nil || c.ScriptPath == "" {
		return nil, ErrUnavailable
	}
	if _, err := os.Stat(c.helperPath()); err != nil {
		return nil, ErrUnavailable
	}
	node, err := exec.LookPath(c.NodeBin)
	if err != nil {
		return nil, ErrUnavailable
	}
	timeout := c.Timeout
	if timeout <= 0 {
		timeout = 60 * time.Second
	}
	runCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	cmd := exec.CommandContext(runCtx, node, c.ScriptPath, name, c.CDPBase)
	out, err := cmd.Output()
	if err != nil {
		if exitErr, ok := err.(*exec.ExitError); ok {
			return nil, fmt.Errorf("%w: helper exit %d: %s", ErrUnavailable, exitErr.ExitCode(), strings.TrimSpace(string(exitErr.Stderr)))
		}
		return nil, fmt.Errorf("%w: %v", ErrUnavailable, err)
	}
	var result Result
	if err := json.Unmarshal(out, &result); err != nil {
		return nil, fmt.Errorf("avbase: decode helper output: %w", err)
	}
	if result.Error == "cloudflare_blocked" {
		return &result, fmt.Errorf("avbase: 浏览器验证未通过，请先在 Brave 里打开一次 avbase.net")
	}
	if result.Error == "not_found" {
		return &result, nil
	}
	if result.Error != "" {
		return &result, fmt.Errorf("avbase: %s %s", result.Error, result.Message)
	}
	return &result, nil
}

// toActressInfo maps the scraped profile onto the shared actress structure.
func toActressInfo(profile *Profile) *metadata.ActressInfo {
	info := &metadata.ActressInfo{
		JapaneseName: strings.TrimSpace(profile.JapaneseName),
		ProfileURL:   strings.TrimSpace(profile.ProfileURL),
	}
	info.HeightCM = parseHeight(profile.Height)
	bust, waist, hips, cup := parseSize(profile.Size)
	info.Bust, info.Waist, info.Hips, info.Cup = bust, waist, hips, cup
	if ts := parseBirthDate(profile.BirthDate); ts > 0 {
		info.BirthDate = int(ts)
	}
	return info
}

// parseHeight extracts the centimetre value from strings such as "169 cm".
func parseHeight(value string) int {
	match := regexp.MustCompile(`(\d{2,3})`).FindStringSubmatch(value)
	if len(match) < 2 {
		return 0
	}
	n, _ := strconv.Atoi(match[1])
	return n
}

// parseSize extracts B/W/H and the cup letter from strings such as "B87(E) W57 H86".
func parseSize(value string) (bust, waist, hips, cup int) {
	bust = firstAVBaseNumber(avbaseBustPattern, value)
	waist = firstAVBaseNumber(avbaseWaistPattern, value)
	hips = firstAVBaseNumber(avbaseHipsPattern, value)
	if match := avbaseCupPattern.FindStringSubmatch(value); len(match) > 1 {
		cup = parseutil.CupLetterToNumber(match[1])
	}
	return
}

func firstAVBaseNumber(pattern *regexp.Regexp, value string) int {
	match := pattern.FindStringSubmatch(value)
	if len(match) < 2 {
		return 0
	}
	n, _ := strconv.Atoi(match[1])
	return n
}

// parseBirthDate converts "1999-04-24" to a Unix timestamp in UTC.
func parseBirthDate(value string) int64 {
	parsed, err := time.Parse("2006-01-02", strings.TrimSpace(value))
	if err != nil {
		return 0
	}
	return parsed.Unix()
}
