package task

import (
	"context"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestIsCloudDirectory(t *testing.T) {
	cases := []struct {
		name     string
		path     string
		cloud    bool
		expected bool
	}{
		{"guangya webdav", "/host/mnt/@remote/webdav/webdav:uid=1000,host=192.168.66.88,url=dav", true, true},
		{"open115", "/host/mnt/@remote/open115/open115:uid=1000,host=open115_8909798,port=,url=/G/LTX", true, true},
		{"115 path without flag", "/mnt/@remote/open115/open115:uid=1000,host=open115_8909798,port=,url=/G/LTX", false, true},
		{"windows backslashes", `C:\mnt\@remote\open115\open115:uid=1000,host=open115_8909798`, false, true},
		{"cloud flag only", "/some/other/mount", true, true},
		{"local library", "/volume3/G/LTX", false, false},
		{"local cutted", "/volume3/G/Cutted", false, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := isCloudDirectory(tc.path, tc.cloud); got != tc.expected {
				t.Fatalf("isCloudDirectory(%q, %v) = %v, want %v", tc.path, tc.cloud, got, tc.expected)
			}
		})
	}
}

func TestCloudSequentialSingleOperation(t *testing.T) {
	local := &Batch{}
	if local.slotFor(linkSlots) != linkSlots || local.slotFor(coverSlots) != coverSlots || local.slotFor(metadataSlots) != metadataSlots {
		t.Fatal("local batch must keep independent concurrency pools")
	}

	cloud := &Batch{}
	cloud.SetCloudSequential(true)
	if !cloud.IsCloudSequential() {
		t.Fatal("cloud sequential flag not set")
	}
	slots := []chan struct{}{
		cloud.slotFor(linkSlots),
		cloud.slotFor(coverSlots),
		cloud.slotFor(metadataSlots),
	}
	for _, slot := range slots {
		if slot != cloudOperationSlots || cap(slot) != 1 {
			t.Fatal("cloud batch must share a single global operation slot")
		}
	}

	var active, maxActive, completed atomic.Int64
	var wg sync.WaitGroup
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	for i := 0; i < 3; i++ {
		wg.Add(1)
		go func(slot chan struct{}) {
			defer wg.Done()
			select {
			case slot <- struct{}{}:
			case <-ctx.Done():
				return
			}
			defer func() { <-slot }()
			cur := active.Add(1)
			for {
				old := maxActive.Load()
				if cur <= old || maxActive.CompareAndSwap(old, cur) {
					break
				}
			}
			time.Sleep(20 * time.Millisecond)
			active.Add(-1)
			completed.Add(1)
		}(slots[i])
	}
	wg.Wait()
	if maxActive.Load() != 1 || completed.Load() != 3 {
		t.Fatalf("expected strictly one active operation, got maxActive=%d completed=%d", maxActive.Load(), completed.Load())
	}
}
