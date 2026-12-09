package machoav

import (
	"context"
	"net/http"
	"os"
	"testing"
	"time"

	"javboss/internal/util"
)

// Live smoke test: only runs when MACHO_LIVE=1 is set.
func TestLiveLookup(t *testing.T) {
	if os.Getenv("MACHO_LIVE") != "1" {
		t.Skip("set MACHO_LIVE=1 to run")
	}
	cookie := os.Getenv("MACHO_COOKIE")
	if cookie != "" {
		SetCookie(cookie)
	}
	var hc *http.Client
	if os.Getenv("MACHO_UTIL_CLIENT") == "1" {
		hc = util.NewDefaultHTTPClient()
	} else {
		hc = &http.Client{Timeout: 20 * time.Second}
	}
	client := New(hc)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	info, err := client.LookupJavByCode(ctx, "BF-557")
	if err != nil {
		t.Fatalf("lookup: %v", err)
	}
	t.Logf("title=%q actors=%v", info.Title, info.Actors)
	if len(info.Actors) == 0 {
		t.Fatalf("no actors parsed")
	}
}
