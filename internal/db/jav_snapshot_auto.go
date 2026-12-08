package db

import (
	"context"
	"encoding/json"
	"strings"
	"time"

	"javboss/internal/common/logging"
	"javboss/internal/jav/scrape/metadata"
)

// autoSnapshotFieldOrder mirrors the rescrape page's row order so a snapshot
// taken during a scan renders exactly like a manual one.
var autoSnapshotFieldOrder = []string{
	"title", "zh_title", "description", "studio", "series", "release_unix",
	"duration_min", "is_uncensored", "actors", "tags", "cover", "sample_images",
}

type autoSnapshotField struct {
	Key     string `json:"key"`
	Source  string `json:"source"`
	Value   any    `json:"value"`
	HasData bool   `json:"has_data"`
}

type autoSnapshotLog struct {
	Source    string   `json:"source"`
	Status    string   `json:"status"`
	ElapsedMS int64    `json:"elapsed_ms"`
	Added     []string `json:"added"`
	Message   string   `json:"message"`
}

type autoSnapshotPayload struct {
	Code   string              `json:"code"`
	Fields []autoSnapshotField `json:"fields"`
	Logs   []autoSnapshotLog   `json:"logs"`
	Info   *metadata.JavInfo   `json:"info"`
}

// recordAutoScrapeSnapshot stores the result of a scan-triggered scrape so the
// rescrape page can show it alongside manual runs.
func (store *Store) recordAutoScrapeSnapshot(ctx context.Context, javID int64, code string, info *metadata.JavInfo) {
	if javID <= 0 || info == nil {
		return
	}
	provider := metadata.ParseProvider(int(info.Provider)).String()
	added := make([]string, 0, len(autoSnapshotFieldOrder))
	fields := make([]autoSnapshotField, 0, len(autoSnapshotFieldOrder))
	for _, key := range autoSnapshotFieldOrder {
		value := autoSnapshotValue(key, info)
		if autoSnapshotHasData(value) {
			added = append(added, key)
		}
		fields = append(fields, autoSnapshotField{
			Key:     key,
			Source:  provider,
			Value:   value,
			HasData: autoSnapshotHasData(value),
		})
	}
	payload := autoSnapshotPayload{
		Code:   code,
		Fields: fields,
		Logs: []autoSnapshotLog{{
			Source: provider,
			Status: "ok",
			Added:  added,
		}},
		Info: info,
	}
	data, err := json.Marshal(payload)
	if err != nil {
		logging.Error("marshal auto scrape snapshot code=%s: %v", code, err)
		return
	}
	saveCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	if _, err := store.SaveJavScrapeSnapshot(saveCtx, javID, code, string(data)); err != nil {
		logging.Error("save auto scrape snapshot code=%s: %v", code, err)
	}
}

func autoSnapshotValue(key string, info *metadata.JavInfo) any {
	switch key {
	case "title":
		return info.Title
	case "zh_title":
		return info.ZhTitle
	case "description":
		return info.Description
	case "studio":
		return info.Studio
	case "series":
		return info.Series
	case "release_unix":
		return info.ReleaseUnix
	case "duration_min":
		return info.DurationMin
	case "is_uncensored":
		if info.IsUncensored == nil {
			return nil
		}
		return *info.IsUncensored
	case "actors":
		return info.Actors
	case "tags":
		return info.Tags
	case "cover":
		return info.CoverURL
	case "sample_images":
		return len(info.SampleImages)
	default:
		return nil
	}
}

func autoSnapshotHasData(value any) bool {
	switch typed := value.(type) {
	case nil:
		return false
	case string:
		return strings.TrimSpace(typed) != ""
	case []string:
		return len(typed) > 0
	case int:
		return typed > 0
	case int64:
		return typed > 0
	case bool:
		return true
	default:
		return false
	}
}
