package main

import (
	"context"
	"errors"
	"log"
	"os"
	"os/signal"
	"runtime"
	"runtime/debug"
	"syscall"
	"time"

	"github.com/criyle/go-judge/env"
	"github.com/criyle/go-judge/env/pool"
	"github.com/criyle/go-judge/filestore"
	"github.com/criyle/go-judge/internal/oj/config"
	"github.com/criyle/go-judge/internal/oj/server"
	"github.com/criyle/go-judge/worker"
	"go.uber.org/zap"
)

func main() {
	cfg := config.Load()

	warnIfNotLinux()

	// File store (for go-judge internal use). Cached compile artifacts expire
	// automatically so long-running services do not fill /judge-tmp.
	fs := filestore.NewTimeout(filestore.NewFileLocalStore(cfg.JudgeTmpDir), 30*time.Minute, time.Minute)

	// Environment builder & pool
	logger, err := zap.NewDevelopment()
	if err != nil {
		log.Fatalf("create logger: %v", err)
	}
	defer func() { _ = logger.Sync() }()
	b, _, err := env.NewBuilder(env.Config{
		MountConf:    cfg.MountConf,
		TmpFsParam:   cfg.TmpFsParam,
		SeccompConf:  cfg.SeccompConf,
		CgroupPrefix: cfg.CgroupPrefix,
		EnableClone3: cfg.EnableClone3,
		CPUCfsPeriod: 100 * time.Millisecond,
	}, logger)
	if err != nil {
		log.Fatalf("create environment builder: %v", err)
	}
	envPool := pool.NewPool(b)

	// On macOS, the sandbox environment pool has a concurrency bug when parallelism > 1.
	// Force parallelism to 1 on non-Linux platforms.
	parallelism := cfg.Parallelism
	if runtime.GOOS != "linux" && parallelism > 1 {
		log.Printf("WARNING: limiting parallelism to 1 on %s (sandbox limitation)", runtime.GOOS)
		parallelism = 1
	}

	// Worker
	w := worker.New(worker.Config{
		FileStore:             fs,
		EnvironmentPool:       envPool,
		Parallelism:           parallelism,
		WorkDir:               cfg.JudgeTmpDir,
		TimeLimitTickInterval: 100 * time.Millisecond,
		ExtraMemoryLimit:      16 * 1024,         // 16KB
		OutputLimit:           256 * 1024 * 1024, // 256MB default
		CopyOutLimit:          256 * 1024 * 1024,
		OpenFileLimit:         256,
	})
	w.Start()

	// Force GC worker (prevents OOM from Go runtime not releasing memory)
	go forceGCWorker()

	srv := server.New(cfg, w)

	// Graceful shutdown
	sig := make(chan os.Signal, 1)
	signal.Notify(sig, syscall.SIGINT, syscall.SIGTERM)

	go func() {
		log.Printf("oj-judger starting on %s (parallelism=%d, goos=%s)", cfg.HTTPAddr, cfg.Parallelism, runtime.GOOS)
		if err := srv.Start(); err != nil && !errors.Is(err, context.Canceled) {
			log.Printf("HTTP server stopped: %v", err)
		}
		sig <- syscall.SIGINT
	}()

	<-sig
	log.Println("Shutting down...")

	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()

	srv.Shutdown(ctx)
	w.Shutdown()
	envPool.Destroy()
	fs.Close()

	log.Println("Shutdown complete")
}

func warnIfNotLinux() {
	if runtime.GOOS != "linux" {
		log.Printf("WARNING: running on %s, sandbox isolation is limited (use Linux for production)", runtime.GOOS)
	}
}

func forceGCWorker() {
	ticker := time.NewTicker(5 * time.Second)
	defer ticker.Stop()
	for range ticker.C {
		var mem runtime.MemStats
		runtime.ReadMemStats(&mem)
		if mem.HeapInuse > 20*1024*1024 { // 20MB
			runtime.GC()
			debug.FreeOSMemory()
		}
	}
}
