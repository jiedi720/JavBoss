package api

import (
	"context"
	"io"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"javboss/internal/common"
	"javboss/internal/jav/scrape/cover"
	"javboss/internal/jav/scrape/metadata"
	"javboss/internal/models"
	"javboss/internal/util"
)

var rescrapeDiffClient = util.NewHTTPClient(12 * time.Second)

// remoteImageSize reads an image's byte size without downloading the whole
// file, so the rescrape page can tell an unchanged image from a new one.
func remoteImageSize(ctx context.Context, url string) (int64, bool) {
	url = strings.TrimSpace(url)
	if url == "" {
		return 0, false
	}
	if size, ok := cachedImageSize(url); ok {
		return size, true
	}
	reqCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	req, err := http.NewRequestWithContext(reqCtx, http.MethodHead, url, nil)
	if err == nil {
		if resp, respErr := rescrapeDiffClient.Do(req); respErr == nil {
			defer resp.Body.Close()
			_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 1024))
			if resp.StatusCode == http.StatusOK && resp.ContentLength > 0 {
				storeImageSize(url, resp.ContentLength)
				return resp.ContentLength, true
			}
		}
	}
	// Some CDNs refuse HEAD; a one-byte range GET still reports the full size.
	req, err = http.NewRequestWithContext(reqCtx, http.MethodGet, url, nil)
	if err != nil {
		return 0, false
	}
	req.Header.Set("Range", "bytes=0-0")
	resp, err := rescrapeDiffClient.Do(req)
	if err != nil {
		return 0, false
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 1024))
	if ranged := resp.Header.Get("Content-Range"); ranged != "" {
		if index := strings.LastIndex(ranged, "/"); index >= 0 {
			if total, parseErr := strconv.ParseInt(strings.TrimSpace(ranged[index+1:]), 10, 64); parseErr == nil && total > 0 {
				storeImageSize(url, total)
				return total, true
			}
		}
	}
	if resp.StatusCode == http.StatusOK && resp.ContentLength > 0 {
		storeImageSize(url, resp.ContentLength)
		return resp.ContentLength, true
	}
	return 0, false
}

var (
	imageSizeMu    sync.Mutex
	imageSizeCache = map[string]int64{}
)

func cachedImageSize(url string) (int64, bool) {
	imageSizeMu.Lock()
	defer imageSizeMu.Unlock()
	size, ok := imageSizeCache[url]
	return size, ok
}

func storeImageSize(url string, size int64) {
	imageSizeMu.Lock()
	if len(imageSizeCache) > 4096 {
		imageSizeCache = map[string]int64{}
	}
	imageSizeCache[url] = size
	imageSizeMu.Unlock()
}

// coverMatchesLocal reports whether the scraped cover is byte-identical in size
// to the cover already on disk.
func coverMatchesLocal(ctx context.Context, code, scrapedURL string) (exists, same bool, localSize, scrapedSize int64) {
	cfg := common.CurrentConfig()
	if cfg == nil || strings.TrimSpace(cfg.JavCoverDir) == "" || !cover.Exists(code) {
		return false, false, 0, 0
	}
	path, ok := cover.FindPath(cfg.JavCoverDir, code)
	if !ok {
		return false, false, 0, 0
	}
	fileInfo, err := os.Stat(path)
	if err != nil {
		return true, false, 0, 0
	}
	localSize = fileInfo.Size()
	scrapedSize, ok = remoteImageSize(ctx, scrapedURL)
	if !ok || scrapedSize == 0 {
		return true, false, localSize, 0
	}
	return true, localSize == scrapedSize, localSize, scrapedSize
}

// samplesMatchStored reports whether the scraped sample set is the same set of
// images that is already stored, judged by image byte size.
func samplesMatchStored(ctx context.Context, current models.JavSampleImages, scraped []metadata.SampleImage) (same bool) {
	if len(current) == 0 || len(scraped) == 0 || len(current) != len(scraped) {
		return false
	}
	type pair struct{ left, right string }
	pairs := make([]pair, 0, len(current))
	for index := range current {
		left := current[index].DetailURL
		if strings.TrimSpace(left) == "" {
			left = current[index].ThumbnailURL
		}
		right := scraped[index].DetailURL
		if strings.TrimSpace(right) == "" {
			right = scraped[index].ThumbnailURL
		}
		if strings.TrimSpace(left) == "" || strings.TrimSpace(right) == "" {
			return false
		}
		pairs = append(pairs, pair{left: left, right: right})
	}

	results := make([]bool, len(pairs))
	sem := make(chan struct{}, 4)
	var wg sync.WaitGroup
	for index, item := range pairs {
		wg.Add(1)
		go func(index int, item pair) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			leftSize, leftOK := remoteImageSize(ctx, item.left)
			if !leftOK {
				results[index] = false
				return
			}
			rightSize, rightOK := remoteImageSize(ctx, item.right)
			results[index] = rightOK && leftSize == rightSize
		}(index, item)
	}
	wg.Wait()
	for _, ok := range results {
		if !ok {
			return false
		}
	}
	return true
}
