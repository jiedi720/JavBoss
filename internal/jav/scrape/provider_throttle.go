package scrape

import (
	"net/http"
	"time"

	"javboss/internal/jav/scrape/internal/ratelimit"
)

// javdbRequestInterval spaces calls to javdb so a batch job cannot look like a
// scraper. The site disables accounts that browse far faster than a human, so
// every javdb request (web and API) goes through one queue per host.
const javdbRequestInterval = 2 * time.Second

type throttleTransport struct {
	base    http.RoundTripper
	limiter *ratelimit.Limiter
}

func (t throttleTransport) RoundTrip(request *http.Request) (*http.Response, error) {
	if err := t.limiter.Wait(request.Context()); err != nil {
		return nil, err
	}
	return t.base.RoundTrip(request)
}

// throttleJavDBClient makes the client wait javdbRequestInterval between calls.
func throttleJavDBClient(client *http.Client, limiter *ratelimit.Limiter) *http.Client {
	if client == nil {
		return nil
	}
	base := client.Transport
	if base == nil {
		base = http.DefaultTransport
	}
	client.Transport = throttleTransport{base: base, limiter: limiter}
	return client
}

var (
	javdbWebLimiter = ratelimit.New(javdbRequestInterval)
	javdbAPILimiter = ratelimit.New(javdbRequestInterval)
)
