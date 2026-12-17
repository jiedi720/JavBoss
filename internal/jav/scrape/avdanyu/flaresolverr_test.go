package avdanyu

import (
	"context"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"
)

func resetFlareBreakerForTest() {
	flareBreakerMu.Lock()
	flareFailStreak = 0
	flareOpenUntil = time.Time{}
	flareBreakerMu.Unlock()
}

func TestFlareSolverrCircuitBreakerStopsAfterRepeatedFailures(t *testing.T) {
	resetFlareBreakerForTest()
	t.Cleanup(resetFlareBreakerForTest)

	var hits int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt32(&hits, 1)
		http.Error(w, "challenge failed", http.StatusInternalServerError)
	}))
	defer srv.Close()

	t.Setenv(flareSolverrURLEnv, srv.URL)
	t.Setenv(flareSolverrProxyEnv, "")

	ctx := context.Background()
	for i := 0; i < flareSolverrFailureThreshold; i++ {
		if _, err := fetchThroughFlareSolverr(ctx, srv.URL, "https://example.com", time.Second); err == nil {
			t.Fatalf("call %d: expected error", i)
		}
	}
	if got := atomic.LoadInt32(&hits); got != flareSolverrFailureThreshold {
		t.Fatalf("hits = %d, want %d", got, flareSolverrFailureThreshold)
	}
	if !CircuitOpen() {
		t.Fatal("breaker should be open after repeated failures")
	}
	if _, err := fetchThroughFlareSolverr(ctx, srv.URL, "https://example.com", time.Second); err != ErrCircuitOpen {
		t.Fatalf("err = %v, want ErrCircuitOpen", err)
	}
	if got := atomic.LoadInt32(&hits); got != flareSolverrFailureThreshold {
		t.Fatalf("breaker open still sent request: hits = %d", got)
	}
}
