// Package qbit is a very small qBittorrent Web API client: just enough to log
// in and find/delete the torrent that owns a file on disk.
package qbit

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// Config comes from the environment so the deployment script can set it
// without touching the database.
type Config struct {
	BaseURL  string
	Username string
	Password string
}

// LoadConfig returns the configured client settings, or ok=false when the
// integration is switched off (empty base URL).
func LoadConfig() (Config, bool) {
	base := strings.TrimRight(strings.TrimSpace(os.Getenv("JAVBOSS_QBIT_URL")), "/")
	if base == "" {
		return Config{}, false
	}
	return Config{
		BaseURL:  base,
		Username: os.Getenv("JAVBOSS_QBIT_USERNAME"),
		Password: os.Getenv("JAVBOSS_QBIT_PASSWORD"),
	}, true
}

// Torrent is the subset of /api/v2/torrents/info we care about.
type Torrent struct {
	Name        string `json:"name"`
	Hash        string `json:"hash"`
	SavePath    string `json:"save_path"`
	ContentPath string `json:"content_path"`
	State       string `json:"state"`
	Tags        string `json:"tags"`
}

type client struct {
	cfg  Config
	http *http.Client
	mu   sync.Mutex
	at   time.Time
}

var (
	sharedMu sync.Mutex
	shared   *client
)

func getClient(cfg Config) *client {
	sharedMu.Lock()
	defer sharedMu.Unlock()
	if shared != nil && shared.cfg == cfg {
		return shared
	}
	jar, _ := cookiejar.New(nil)
	shared = &client{cfg: cfg, http: &http.Client{Jar: jar, Timeout: 20 * time.Second}}
	return shared
}

func (c *client) login(ctx context.Context) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	if !c.at.IsZero() && time.Since(c.at) < 25*time.Minute {
		return nil
	}
	form := url.Values{}
	form.Set("username", c.cfg.Username)
	form.Set("password", c.cfg.Password)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost,
		c.cfg.BaseURL+"/api/v2/auth/login", strings.NewReader(form.Encode()))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("Referer", c.cfg.BaseURL)
	resp, err := c.http.Do(req)
	if err != nil {
		return fmt.Errorf("qbit login: %w", err)
	}
	defer resp.Body.Close()
	// qBittorrent 4.x answers 200 "Ok.", 5.x answers 204 No Content.
	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusNoContent {
		return fmt.Errorf("qbit login: status %d", resp.StatusCode)
	}
	c.at = time.Now()
	return nil
}

// doForm posts form fields in the body. qBittorrent 5.x rejects these calls
// when the values travel in the query string (405/400).
func (c *client) doForm(ctx context.Context, path string, form url.Values) error {
	if err := c.login(ctx); err != nil {
		return err
	}
	body := form.Encode()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.cfg.BaseURL+path, strings.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("Referer", c.cfg.BaseURL)
	resp, err := c.http.Do(req)
	if err != nil {
		return fmt.Errorf("qbit %s: %w", path, err)
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusForbidden {
		c.mu.Lock()
		c.at = time.Time{}
		c.mu.Unlock()
		return errors.New("qbit: unauthorised")
	}
	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusNoContent {
		detail, _ := io.ReadAll(io.LimitReader(resp.Body, 200))
		return fmt.Errorf("qbit %s: status %d %s", path, resp.StatusCode, strings.TrimSpace(string(detail)))
	}
	return nil
}

func (c *client) do(ctx context.Context, method, path string, query url.Values, out any) error {
	if err := c.login(ctx); err != nil {
		return err
	}
	target := c.cfg.BaseURL + path
	if len(query) > 0 {
		target += "?" + query.Encode()
	}
	req, err := http.NewRequestWithContext(ctx, method, target, nil)
	if err != nil {
		return err
	}
	req.Header.Set("Referer", c.cfg.BaseURL)
	resp, err := c.http.Do(req)
	if err != nil {
		return fmt.Errorf("qbit %s: %w", path, err)
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusForbidden {
		c.mu.Lock()
		c.at = time.Time{}
		c.mu.Unlock()
		return errors.New("qbit: unauthorised")
	}
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("qbit %s: status %d", path, resp.StatusCode)
	}
	if out != nil {
		return json.NewDecoder(resp.Body).Decode(out)
	}
	return nil
}

// Torrents lists every torrent in the session.
func Torrents(ctx context.Context) ([]Torrent, error) {
	cfg, ok := LoadConfig()
	if !ok {
		return nil, nil
	}
	c := getClient(cfg)
	var rows []Torrent
	if err := c.do(ctx, http.MethodGet, "/api/v2/torrents/info", nil, &rows); err != nil {
		return nil, err
	}
	return rows, nil
}

// DeleteTorrent drops one torrent and, when asked, its files.
func DeleteTorrent(ctx context.Context, hash string, deleteFiles bool) error {
	cfg, ok := LoadConfig()
	if !ok {
		return nil
	}
	c := getClient(cfg)
	form := url.Values{}
	form.Set("hashes", hash)
	// qBittorrent 5.x rejects the call unless deleteFiles is present, even when
	// it is false.
	if deleteFiles {
		form.Set("deleteFiles", "true")
	} else {
		form.Set("deleteFiles", "false")
	}
	return c.doForm(ctx, "/api/v2/torrents/delete", form)
}

// hostVariants expands a container path into the host paths qBittorrent reports,
// because the app mounts the library at /G and /G2 while qB sees /volume3/G and
// /mnt/@usb/sdd2/G2 (and everything behind /host).
var hostMounts = [][2]string{
	{"/G/", "/volume3/G/"},
	{"/G2/", "/mnt/@usb/sdd2/G2/"},
}

func hostVariants(path string) []string {
	seen := map[string]bool{}
	out := make([]string, 0, 6)
	add := func(value string) {
		value = filepath.Clean(value)
		if value == "" || value == "." || value == string(filepath.Separator) || seen[value] {
			return
		}
		seen[value] = true
		out = append(out, value)
	}

	add(path)
	// The app may already hand us the host-visible path (/host/volume3/G/...).
	host := strings.TrimPrefix(filepath.Clean(path), "/host")
	add(host)
	add("/host" + host)
	for _, mount := range hostMounts {
		container, real := mount[0], mount[1]
		if strings.HasPrefix(host, container) {
			mapped := real + strings.TrimPrefix(host, container)
			add(mapped)
			add("/host" + mapped)
		}
		if strings.HasPrefix(host, real) {
			mapped := container + strings.TrimPrefix(host, real)
			add(mapped)
			add("/host" + mapped)
		}
	}
	return out
}

// FindByPath returns the torrent whose content sits at, inside, or above the
// given filesystem path.
func FindByPath(ctx context.Context, path string) (*Torrent, error) {
	rows, err := Torrents(ctx)
	if err != nil || len(rows) == 0 {
		return nil, err
	}
	targets := hostVariants(filepath.Clean(path))
	var best *Torrent
	bestScore := -1
	for i := range rows {
		row := &rows[i]
		candidates := []string{row.ContentPath, filepath.Join(row.SavePath, row.Name)}
		for _, cand := range candidates {
			cand = filepath.Clean(strings.TrimSpace(cand))
			if cand == "" || cand == "." {
				continue
			}
			for _, target := range targets {
				score := -1
				switch {
				case cand == target:
					score = 3
				case strings.HasPrefix(target, cand+string(filepath.Separator)):
					// torrent is a folder that contains the file
					score = 2
				case strings.HasPrefix(cand, target+string(filepath.Separator)):
					// the file is a folder-level path for the torrent payload
					score = 1
				}
				if score > bestScore {
					bestScore = score
					best = row
				}
			}
		}
	}
	if bestScore < 0 {
		return nil, nil
	}
	return best, nil
}
