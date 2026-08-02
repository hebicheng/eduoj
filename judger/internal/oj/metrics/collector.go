package metrics

import (
	"fmt"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// Collector tracks judge service metrics for Prometheus scraping.
// Thread-safe; designed for the Prometheus text exposition format.
type Collector struct {
	// Counters
	totalRequests   atomic.Int64
	totalCompiles   atomic.Int64
	compileErrors   atomic.Int64
	systemErrors    atomic.Int64

	// Verdict counters (by verdict string)
	verdictMu sync.RWMutex
	verdicts  map[string]*atomic.Int64

	// Timing (rolling: sum + count for average)
	timingMu        sync.RWMutex
	totalJudgeTimeUs atomic.Int64 // microseconds
	timedJudgeCount  atomic.Int64

	// Start time for uptime
	startTime time.Time
}

// NewCollector creates a new metrics collector.
func NewCollector() *Collector {
	return &Collector{
		verdicts:  make(map[string]*atomic.Int64),
		startTime: time.Now(),
	}
}

// RecordRequest increments the total request counter.
func (c *Collector) RecordRequest() {
	c.totalRequests.Add(1)
}

// RecordCompile increments the compile counter.
func (c *Collector) RecordCompile() {
	c.totalCompiles.Add(1)
}

// RecordCompileError increments the compile error counter.
func (c *Collector) RecordCompileError() {
	c.compileErrors.Add(1)
}

// RecordSystemError increments the system error counter.
func (c *Collector) RecordSystemError() {
	c.systemErrors.Add(1)
}

// RecordVerdict increments the counter for a specific verdict.
func (c *Collector) RecordVerdict(verdict string) {
	c.verdictMu.RLock()
	ctr, ok := c.verdicts[verdict]
	c.verdictMu.RUnlock()

	if ok {
		ctr.Add(1)
		return
	}

	c.verdictMu.Lock()
	// Double-check after acquiring write lock
	if ctr, ok = c.verdicts[verdict]; ok {
		c.verdictMu.Unlock()
		ctr.Add(1)
		return
	}
	ctr = &atomic.Int64{}
	ctr.Add(1)
	c.verdicts[verdict] = ctr
	c.verdictMu.Unlock()
}

// RecordTiming records a judge duration.
func (c *Collector) RecordTiming(d time.Duration) {
	c.totalJudgeTimeUs.Add(d.Microseconds())
	c.timedJudgeCount.Add(1)
}

// RecordFullJudge records all metrics for a completed judge run.
func (c *Collector) RecordFullJudge(verdict string, d time.Duration) {
	c.RecordRequest()
	c.RecordVerdict(verdict)
	c.RecordTiming(d)
	if verdict == "CE" {
		c.RecordCompileError()
	}
	if verdict == "SE" {
		c.RecordSystemError()
	}
}

// Snapshot returns a point-in-time copy of all metrics.
type Snapshot struct {
	TotalRequests  int64
	TotalCompiles  int64
	CompileErrors  int64
	SystemErrors   int64
	Verdicts       map[string]int64
	AvgJudgeTimeMs float64
	UptimeSeconds  int64
}

// Snapshot returns the current metrics snapshot.
func (c *Collector) Snapshot() Snapshot {
	s := Snapshot{
		TotalRequests: c.totalRequests.Load(),
		TotalCompiles: c.totalCompiles.Load(),
		CompileErrors: c.compileErrors.Load(),
		SystemErrors:  c.systemErrors.Load(),
		Verdicts:      make(map[string]int64),
		UptimeSeconds: int64(time.Since(c.startTime).Seconds()),
	}

	c.verdictMu.RLock()
	for k, v := range c.verdicts {
		s.Verdicts[k] = v.Load()
	}
	c.verdictMu.RUnlock()

	if count := c.timedJudgeCount.Load(); count > 0 {
		s.AvgJudgeTimeMs = float64(c.totalJudgeTimeUs.Load()) / float64(count) / 1000.0
	}

	return s
}

// PrometheusText returns metrics in Prometheus text exposition format.
// Callers should pass current running/queued values for gauge metrics.
func (c *Collector) PrometheusText(running, queued int) string {
	s := c.Snapshot()
	var sb strings.Builder

	prefix := "oj_judger"

	// Gauges (live values from limiter)
	sb.WriteString(fmt.Sprintf("# HELP %s_running Current number of executing judge tasks\n", prefix))
	sb.WriteString(fmt.Sprintf("# TYPE %s_running gauge\n", prefix))
	sb.WriteString(fmt.Sprintf("%s_running %d\n", prefix, running))

	sb.WriteString(fmt.Sprintf("# HELP %s_queued Current number of waiting judge tasks\n", prefix))
	sb.WriteString(fmt.Sprintf("# TYPE %s_queued gauge\n", prefix))
	sb.WriteString(fmt.Sprintf("%s_queued %d\n", prefix, queued))

	// Counters
	sb.WriteString(fmt.Sprintf("# HELP %s_requests_total Total number of judge requests\n", prefix))
	sb.WriteString(fmt.Sprintf("# TYPE %s_requests_total counter\n", prefix))
	sb.WriteString(fmt.Sprintf("%s_requests_total %d\n", prefix, s.TotalRequests))

	sb.WriteString(fmt.Sprintf("# HELP %s_compiles_total Total number of compilations\n", prefix))
	sb.WriteString(fmt.Sprintf("# TYPE %s_compiles_total counter\n", prefix))
	sb.WriteString(fmt.Sprintf("%s_compiles_total %d\n", prefix, s.TotalCompiles))

	sb.WriteString(fmt.Sprintf("# HELP %s_compile_errors_total Total compile errors (CE)\n", prefix))
	sb.WriteString(fmt.Sprintf("# TYPE %s_compile_errors_total counter\n", prefix))
	sb.WriteString(fmt.Sprintf("%s_compile_errors_total %d\n", prefix, s.CompileErrors))

	sb.WriteString(fmt.Sprintf("# HELP %s_system_errors_total Total system errors (SE)\n", prefix))
	sb.WriteString(fmt.Sprintf("# TYPE %s_system_errors_total counter\n", prefix))
	sb.WriteString(fmt.Sprintf("%s_system_errors_total %d\n", prefix, s.SystemErrors))

	// Verdict counters
	sb.WriteString(fmt.Sprintf("# HELP %s_verdicts_total Verdict counts by type\n", prefix))
	sb.WriteString(fmt.Sprintf("# TYPE %s_verdicts_total counter\n", prefix))
	for _, v := range []string{"AC", "WA", "TLE", "MLE", "RE", "CE", "PE", "OLE", "SE"} {
		if count, ok := s.Verdicts[v]; ok {
			sb.WriteString(fmt.Sprintf("%s_verdicts_total{verdict=\"%s\"} %d\n", prefix, v, count))
		}
	}

	// Average judge time
	sb.WriteString(fmt.Sprintf("# HELP %s_avg_judge_time_ms Average judge time in milliseconds\n", prefix))
	sb.WriteString(fmt.Sprintf("# TYPE %s_avg_judge_time_ms gauge\n", prefix))
	sb.WriteString(fmt.Sprintf("%s_avg_judge_time_ms %.2f\n", prefix, s.AvgJudgeTimeMs))

	// Runtime info
	sb.WriteString(fmt.Sprintf("# HELP %s_uptime_seconds Service uptime in seconds\n", prefix))
	sb.WriteString(fmt.Sprintf("# TYPE %s_uptime_seconds gauge\n", prefix))
	sb.WriteString(fmt.Sprintf("%s_uptime_seconds %d\n", prefix, s.UptimeSeconds))

	return sb.String()
}
