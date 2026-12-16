package scrape

import (
	"net/http"
	"time"

	"javboss/internal/jav/scrape/internal/ratelimit"
)

// javdbRequestInterval 模拟人类浏览：每两次请求之间随机隔 15~30 秒，
// 不再用 2 秒间隔批量刷页面；同一个 host 共用队列，并发请求也会排队。
const (
	javdbRequestInterval = 15 * time.Second
	javdbRequestJitter   = 15 * time.Second
)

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
	javdbWebLimiter = ratelimit.NewWithJitter(javdbRequestInterval, javdbRequestInterval+javdbRequestJitter)
	javdbAPILimiter = ratelimit.NewWithJitter(javdbRequestInterval, javdbRequestInterval+javdbRequestJitter)
)
