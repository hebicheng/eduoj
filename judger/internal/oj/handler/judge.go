package handler

import (
	"context"
	"fmt"
	"net/http"
	"time"

	"github.com/criyle/go-judge/internal/oj/compiler"
	"github.com/criyle/go-judge/internal/oj/judge"
	judgelimiter "github.com/criyle/go-judge/internal/oj/limiter"
	"github.com/criyle/go-judge/internal/oj/metrics"
	"github.com/criyle/go-judge/internal/oj/model"
	"github.com/criyle/go-judge/internal/oj/sse"
	"github.com/criyle/go-judge/internal/oj/testcase"
	"github.com/gin-gonic/gin"
)

// JudgeHandler handles POST /api/judge.
type JudgeHandler struct {
	runner      *judge.Runner
	registry    *compiler.Registry
	testcaseMgr *testcase.Manager
	limiter     *judgelimiter.ConcurrencyLimiter
	metrics     *metrics.Collector
}

// NewJudgeHandler creates a new judge handler.
func NewJudgeHandler(runner *judge.Runner, reg *compiler.Registry, tm *testcase.Manager, l *judgelimiter.ConcurrencyLimiter, m *metrics.Collector) *JudgeHandler {
	return &JudgeHandler{
		runner:      runner,
		registry:    reg,
		testcaseMgr: tm,
		limiter:     l,
		metrics:     m,
	}
}

// HandleJudge handles POST /api/judge with SSE streaming response.
// It uses a concurrency limiter to bound the number of simultaneous judge executions.
func (h *JudgeHandler) HandleJudge(c *gin.Context) {
	var req model.JudgeRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	// Validate
	if req.TcID == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tcId is required"})
		return
	}
	if err := testcase.ValidateID("tcId", req.TcID); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	if req.SubmissionID == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "submissionId is required"})
		return
	}
	if err := testcase.ValidateID("submissionId", req.SubmissionID); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	if req.Source == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "source is required"})
		return
	}
	if len(req.Source) > 1024*1024 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "source must be <= 1MiB"})
		return
	}
	if !h.registry.Exists(req.Language) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "unknown language: " + req.Language})
		return
	}
	if req.TimeLimitMs <= 0 || req.TimeLimitMs > 60000 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "timeLimitMs must be 1..60000"})
		return
	}
	if req.MemoryLimitMb <= 0 || req.MemoryLimitMb > 4096 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "memoryLimitMb must be 1..4096"})
		return
	}
	if req.OutputLimitKb < 0 || req.OutputLimitKb > 256*1024 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "outputLimitKb must be 0..262144"})
		return
	}
	if !h.testcaseMgr.Exists(req.TcID) {
		c.JSON(http.StatusNotFound, gin.H{"error": "testcase not found", "tcId": req.TcID})
		return
	}
	// Validate checker / spj parameters.
	if ok, msg := validateCheckerParams(req.Checker, req.SpjLanguage, req.SpjSource, h.registry); !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": msg})
		return
	}

	// Acquire concurrency slot.
	// Wait up to 60s for a slot; if no slot becomes available, respond with 503.
	if !h.limiter.WaitWithTimeout(c.Request.Context(), 60*time.Second) {
		c.JSON(http.StatusServiceUnavailable, gin.H{
			"error":   "judge queue full, please retry later",
			"queued":  h.limiter.Queued(),
			"running": h.limiter.Running(),
		})
		return
	}
	defer h.limiter.Release()

	// Setup SSE
	sseWriter, err := sse.NewWriter(c.Writer)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "SSE not supported"})
		return
	}

	// Run judging pipeline with timeout context.
	ctx, cancel := context.WithTimeout(c.Request.Context(), 120*time.Second)
	defer cancel()

	start := time.Now()
	if lang, err := h.registry.Get(req.Language); err == nil && lang.NeedsCompile() {
		h.metrics.RecordCompile()
	}
	verdict := h.runner.Run(ctx, &req, sseWriter)
	h.metrics.RecordFullJudge(verdict, time.Since(start))
}

// HandleRun handles POST /api/run with inline testcases.
// Source is compiled once and run against every testcase in order.
func (h *JudgeHandler) HandleRun(c *gin.Context) {
	var req model.RunRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	if req.RunID == "" {
		req.RunID = fmt.Sprintf("run-%d", time.Now().UnixNano())
	}
	if err := testcase.ValidateID("runId", req.RunID); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	if req.Source == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "source is required"})
		return
	}
	if len(req.Source) > 1024*1024 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "source must be <= 1MiB"})
		return
	}
	for i, tc := range req.Testcases {
		if len(tc.Input) > 1024*1024 {
			c.JSON(http.StatusBadRequest, gin.H{"error": fmt.Sprintf("testcases[%d].input must be <= 1MiB", i)})
			return
		}
		if len(tc.ExpectedOutput) > 1024*1024 {
			c.JSON(http.StatusBadRequest, gin.H{"error": fmt.Sprintf("testcases[%d].expectedOutput must be <= 1MiB", i)})
			return
		}
	}
	if !h.registry.Exists(req.Language) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "unknown language: " + req.Language})
		return
	}
	if req.Checker == "" {
		req.Checker = model.CheckerStandard
	}
	// Validate checker / spj parameters.
	if ok, msg := validateCheckerParams(req.Checker, req.SpjLanguage, req.SpjSource, h.registry); !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": msg})
		return
	}
	if req.TimeLimitMs <= 0 || req.TimeLimitMs > 60000 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "timeLimitMs must be 1..60000"})
		return
	}
	if req.MemoryLimitMb <= 0 || req.MemoryLimitMb > 4096 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "memoryLimitMb must be 1..4096"})
		return
	}
	if req.OutputLimitKb < 0 || req.OutputLimitKb > 256*1024 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "outputLimitKb must be 0..262144"})
		return
	}

	if !h.limiter.WaitWithTimeout(c.Request.Context(), 60*time.Second) {
		c.JSON(http.StatusServiceUnavailable, gin.H{
			"error":   "judge queue full, please retry later",
			"queued":  h.limiter.Queued(),
			"running": h.limiter.Running(),
		})
		return
	}
	defer h.limiter.Release()

	sseWriter, err := sse.NewWriter(c.Writer)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "SSE not supported"})
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 120*time.Second)
	defer cancel()

	start := time.Now()
	if lang, err := h.registry.Get(req.Language); err == nil && lang.NeedsCompile() {
		h.metrics.RecordCompile()
	}
	verdict := h.runner.RunInline(ctx, &req, sseWriter)
	h.metrics.RecordFullJudge(verdict, time.Since(start))
}
