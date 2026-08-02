package limiter

import (
	"context"
	"sync/atomic"
	"time"
)

// ConcurrencyLimiter controls the maximum number of concurrent judge executions.
// It uses a buffered channel as a semaphore and tracks running/queued counts
// for observability via the health endpoint.
type ConcurrencyLimiter struct {
	sem      chan struct{}
	running  atomic.Int32
	queued   atomic.Int32
	capacity int
}

// New creates a limiter with the given max concurrency.
func New(capacity int) *ConcurrencyLimiter {
	return &ConcurrencyLimiter{
		sem:      make(chan struct{}, capacity),
		capacity: capacity,
	}
}

// Acquire blocks until a concurrency slot is available or the context is cancelled.
// It increments the queued counter while waiting and moves it to running once acquired.
// Returns false if the context was cancelled before a slot became available.
func (l *ConcurrencyLimiter) Acquire(ctx context.Context) bool {
	l.queued.Add(1)
	defer l.queued.Add(-1)

	select {
	case l.sem <- struct{}{}:
		l.running.Add(1)
		return true
	case <-ctx.Done():
		return false
	}
}

// TryAcquire attempts to acquire a slot without blocking.
// Returns true if a slot was immediately available.
func (l *ConcurrencyLimiter) TryAcquire() bool {
	l.queued.Add(1)
	select {
	case l.sem <- struct{}{}:
		l.queued.Add(-1)
		l.running.Add(1)
		return true
	default:
		l.queued.Add(-1)
		return false
	}
}

// Release frees a concurrency slot. Must be called after a successful Acquire.
func (l *ConcurrencyLimiter) Release() {
	l.running.Add(-1)
	<-l.sem
}

// Running returns the number of currently executing judge tasks.
func (l *ConcurrencyLimiter) Running() int {
	return int(l.running.Load())
}

// Queued returns the number of judge tasks waiting for a slot.
func (l *ConcurrencyLimiter) Queued() int {
	return int(l.queued.Load())
}

// Capacity returns the maximum concurrency.
func (l *ConcurrencyLimiter) Capacity() int {
	return l.capacity
}

// WaitWithTimeout attempts to acquire a slot, waiting up to the given duration.
func (l *ConcurrencyLimiter) WaitWithTimeout(ctx context.Context, timeout time.Duration) bool {
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	return l.Acquire(ctx)
}
