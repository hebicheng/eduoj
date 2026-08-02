package server

import (
	"context"
	"net/http"
	"strings"
	"time"

	"github.com/criyle/go-judge/internal/oj/compiler"
	"github.com/criyle/go-judge/internal/oj/config"
	"github.com/criyle/go-judge/internal/oj/handler"
	"github.com/criyle/go-judge/internal/oj/judge"
	"github.com/criyle/go-judge/internal/oj/limiter"
	"github.com/criyle/go-judge/internal/oj/metrics"
	"github.com/criyle/go-judge/internal/oj/model"
	"github.com/criyle/go-judge/internal/oj/testcase"
	"github.com/criyle/go-judge/worker"
	"github.com/gin-gonic/gin"
)

// Server wraps the HTTP server and all dependencies.
type Server struct {
	cfg        *config.Config
	httpServer *http.Server
	worker     worker.Worker
	limiter    *limiter.ConcurrencyLimiter
	metrics    *metrics.Collector
	startTime  time.Time
}

// New creates a new Server with all dependencies wired up.
func New(cfg *config.Config, w worker.Worker) *Server {
	return &Server{
		cfg:       cfg,
		worker:    w,
		limiter:   limiter.New(cfg.Parallelism),
		metrics:   metrics.NewCollector(),
		startTime: time.Now(),
	}
}

// RegisterRoutes sets up all HTTP routes.
func (s *Server) RegisterRoutes() http.Handler {
	if s.cfg.Release {
		gin.SetMode(gin.ReleaseMode)
	}
	r := gin.New()
	r.Use(gin.Recovery())
	r.Use(maxBytes(256 << 20))

	// Limit multipart form memory to 128MB to prevent OOM from large uploads
	r.MaxMultipartMemory = 128 << 20 // 128 MB

	// Auth middleware
	if s.cfg.AuthToken != "" {
		r.Use(s.tokenAuth(s.cfg.AuthToken))
	}

	// Dependencies
	registry := compiler.NewRegistry()
	testcaseMgr := testcase.NewManager(s.cfg.JudgeTestcaseDir)
	runner := judge.NewRunner(s.worker, registry, testcaseMgr, s.cfg.JudgeTmpDir)

	// Handlers
	testcaseH := handler.NewTestcaseHandler(testcaseMgr)
	judgeH := handler.NewJudgeHandler(runner, registry, testcaseMgr, s.limiter, s.metrics)

	// Routes
	r.GET("/api/health", s.handleHealth)
	r.GET("/api/metrics", s.handleMetrics)

	testcaseGroup := r.Group("/api/testcase")
	{
		testcaseGroup.POST("/upload", testcaseH.HandleUpload)
		testcaseGroup.DELETE("/:tcId", testcaseH.HandleDelete)
	}

	r.POST("/api/judge", judgeH.HandleJudge)
	r.POST("/api/run", judgeH.HandleRun)
	r.POST("/api/compile", judgeH.HandleCompile)

	return r
}

// Start begins listening on the configured address.
func (s *Server) Start() error {
	s.httpServer = &http.Server{
		Addr:    s.cfg.HTTPAddr,
		Handler: s.RegisterRoutes(),
	}
	return s.httpServer.ListenAndServe()
}

// Shutdown gracefully stops the server.
func (s *Server) Shutdown(ctx context.Context) error {
	return s.httpServer.Shutdown(ctx)
}

func (s *Server) handleHealth(c *gin.Context) {
	status := "ok"
	running := s.limiter.Running()
	queued := s.limiter.Queued()
	// Degraded: all slots are busy and there are queued requests
	if running >= s.limiter.Capacity() && queued > 0 {
		status = "degraded"
	}

	c.JSON(http.StatusOK, model.HealthResponse{
		Status:      status,
		Version:     "1.1.0",
		Uptime:      int64(time.Since(s.startTime).Seconds()),
		Concurrency: s.limiter.Capacity(),
		Running:     running,
		Queued:      queued,
	})
}

func (s *Server) handleMetrics(c *gin.Context) {
	c.Data(http.StatusOK, "text/plain; version=0.0.4",
		[]byte(s.metrics.PrometheusText(s.limiter.Running(), s.limiter.Queued())))
}

func (s *Server) tokenAuth(token string) gin.HandlerFunc {
	const bearer = "Bearer "
	return func(c *gin.Context) {
		reqToken := c.GetHeader("Authorization")
		if strings.HasPrefix(reqToken, bearer) && reqToken[len(bearer):] == token {
			c.Next()
			return
		}
		c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{
			"error": "unauthorized: invalid or missing Bearer token",
		})
	}
}

func maxBytes(limit int64) gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, limit)
		c.Next()
	}
}
