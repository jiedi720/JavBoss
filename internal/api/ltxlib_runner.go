package api

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"strings"
	"time"

	"javboss/internal/common/logging"
)

// launchJavFavoriteLtxlibRunner starts a one-shot host-side runner container
// through the Docker socket already visible under /host/run/docker.sock.
// The runner processes pending sync requests and exits; nothing stays resident.
func launchJavFavoriteLtxlibRunner() error {
	socket := strings.TrimSpace(os.Getenv("JAVBOSS_DOCKER_SOCKET"))
	if socket == "" {
		for _, candidate := range []string{"/host/run/docker.sock", "/var/run/docker.sock"} {
			if info, err := os.Stat(candidate); err == nil && info.Mode()&os.ModeSocket != 0 {
				socket = candidate
				break
			}
		}
	}
	if socket == "" {
		return fmt.Errorf("docker socket not found")
	}

	client := &http.Client{
		Timeout: 20 * time.Second,
		Transport: &http.Transport{
			DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
				return (&net.Dialer{Timeout: 5 * time.Second}).DialContext(ctx, "unix", socket)
			},
		},
	}

	createPayload := map[string]any{
		"Image":      "nousresearch/hermes-agent:latest",
		"Entrypoint": []string{"/opt/hermes/.venv/bin/python3"},
		"Cmd":        []string{"/opt/data/scripts/javboss_ltxlib_listener.py", "--once"},
		"Env": []string{
			"PYTHONUNBUFFERED=1",
			"JB_URL=http://192.168.66.88:8656",
		},
		"HostConfig": map[string]any{
			"AutoRemove": true,
			"Binds": []string{
				"/volume1/docker/hermes-agent/data:/opt/data",
				"/var/run/docker.sock:/var/run/docker.sock",
			},
		},
	}
	body, err := json.Marshal(createPayload)
	if err != nil {
		return fmt.Errorf("marshal runner payload: %w", err)
	}
	resp, err := client.Post("http://docker/containers/create", "application/json", bytes.NewReader(body))
	if err != nil {
		return fmt.Errorf("create runner: %w", err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("create runner: HTTP %d %s", resp.StatusCode, strings.TrimSpace(string(raw)))
	}
	var created struct {
		ID string `json:"Id"`
	}
	if err := json.Unmarshal(raw, &created); err != nil || created.ID == "" {
		return fmt.Errorf("create runner: invalid response %s", strings.TrimSpace(string(raw)))
	}
	startReq, _ := http.NewRequest(http.MethodPost, "http://docker/containers/"+created.ID+"/start", nil)
	startResp, err := client.Do(startReq)
	if err != nil {
		return fmt.Errorf("start runner: %w", err)
	}
	defer startResp.Body.Close()
	if startResp.StatusCode >= 300 && startResp.StatusCode != http.StatusNotModified {
		startRaw, _ := io.ReadAll(io.LimitReader(startResp.Body, 2048))
		return fmt.Errorf("start runner: HTTP %d %s", startResp.StatusCode, strings.TrimSpace(string(startRaw)))
	}
	logging.Info("ltxlib sync runner started: %s", created.ID[:min(len(created.ID), 12)])
	return nil
}
