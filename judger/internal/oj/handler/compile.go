package handler

import (
	"net/http"
	"time"

	"github.com/criyle/go-judge/internal/oj/model"
	"github.com/criyle/go-judge/internal/oj/sse"
	"github.com/gin-gonic/gin"
)

// HandleCompile handles POST /api/compile — compile source only, no execution.
// Mirrors HandleJudge for validation, concurrency limiting, and SSE wiring.
func (h *JudgeHandler) HandleCompile(c *gin.Context) {
	var req model.CompileRequest
	if err := c.ShouldBindJSON(&req); err != nil {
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

	// Acquire concurrency slot — same limiter and timeout as /api/judge.
	if !h.limiter.WaitWithTimeout(c.Request.Context(), 60*time.Second) {
		c.JSON(http.StatusServiceUnavailable, gin.H{
			"error":   "judge queue full, please retry later",
			"queued":  h.limiter.Queued(),
			"running": h.limiter.Running(),
		})
		return
	}
	defer h.limiter.Release()

	// SSE setup — same pattern as HandleJudge.
	sw, err := sse.NewWriter(c.Writer)
	if err != nil {
		// Writer headers not yet sent, safe to fall back to plain JSON.
		c.JSON(http.StatusInternalServerError, gin.H{"error": "SSE not supported"})
		return
	}

	// Stream a "compiling" status, then the final result.
	_ = sw.WriteStatus(model.StatusCompiling, 0, 1)

	res := h.runner.CompileOnly(c.Request.Context(), req)

	// Wrap CompileResponse in an SSE event:final. The go-judge sse.Writer only
	// exposes WriteFinal(model.FinalSummary), so emit the final event manually.
	if err := sw.WriteEvent("final", res); err != nil {
		// Headers already sent; nothing more we can do.
		return
	}
}
