// Package ratelimit spaces request starts for a provider or shared site.
package ratelimit

import (
	"context"
	"math/rand/v2"
	"sync"
	"time"
)

type Limiter struct {
	mu       sync.Mutex
	next     time.Time
	interval time.Duration
	jitter   time.Duration
}

func New(interval time.Duration) *Limiter { return &Limiter{interval: interval} }

// NewWithJitter 每次请求后随机等待 [min, max) 秒，模拟人类浏览节奏。
func NewWithJitter(min, max time.Duration) *Limiter {
	if max <= min {
		return &Limiter{interval: min}
	}
	return &Limiter{interval: min, jitter: max - min}
}

func (l *Limiter) delay() time.Duration {
	if l.jitter <= 0 {
		return l.interval
	}
	return l.interval + time.Duration(rand.Int64N(int64(l.jitter)))
}

func (l *Limiter) Wait(ctx context.Context) error {
	for {
		if err := ctx.Err(); err != nil {
			return err
		}
		l.mu.Lock()
		now := time.Now()
		if !now.Before(l.next) {
			l.next = now.Add(l.delay())
			l.mu.Unlock()
			return nil
		}
		wait := time.Until(l.next)
		l.mu.Unlock()
		timer := time.NewTimer(wait)
		select {
		case <-ctx.Done():
			timer.Stop()
			return ctx.Err()
		case <-timer.C:
		}
	}
}
