package cover

import (
	"context"
	"errors"
	"sync"
	"sync/atomic"
)

var active atomic.Pointer[queue]

type ensureCall struct {
	done chan struct{}
	err  error
}

var (
	ensureMu      sync.Mutex
	ensureRunning = make(map[string]*ensureCall)
)

// Ensure downloads one cover synchronously, sharing an in-flight download for
// the same code. Used by scrape tasks so the cover step reports a real result.
func Ensure(ctx context.Context, code string) error {
	q := active.Load()
	if q == nil {
		return errors.New("cover downloads are not configured")
	}
	code = normalizeCode(code)
	if code == "" {
		return errors.New("empty code")
	}
	if exists(q.coverDir, code) {
		return nil
	}
	ensureMu.Lock()
	if call, ok := ensureRunning[code]; ok {
		ensureMu.Unlock()
		select {
		case <-call.done:
			return call.err
		case <-ctx.Done():
			return ctx.Err()
		}
	}
	call := &ensureCall{done: make(chan struct{})}
	ensureRunning[code] = call
	ensureMu.Unlock()

	call.err = handleTask(ctx, q.coverDir, q.providers, code)
	ensureMu.Lock()
	delete(ensureRunning, code)
	ensureMu.Unlock()
	close(call.done)
	return call.err
}

// Start configures and starts cover downloads. Call once before starting consumers.
// An empty directory disables background downloads.
func Start(ctx context.Context, coverDir string) {
	q := newQueue(coverDir)
	active.Store(q)
	q.Start(ctx)
}

// Enqueue schedules a cover download, or does nothing when downloads are disabled.
func Enqueue(code string) { active.Load().Enqueue(code) }

// Exists reports whether a valid cover is cached in the configured directory.
// Use FindPath to look in a directory without starting background downloads.
func Exists(code string) bool {
	q := active.Load()
	return q != nil && exists(q.coverDir, code)
}

// Enabled reports whether background cover downloads are configured.
func Enabled() bool { return active.Load() != nil }
