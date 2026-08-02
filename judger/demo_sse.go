//go:build ignore
// +build ignore

// oj-judger SSE 演示：编译一次 + 逐测试点运行 + SSE 流式推送
// 用法: cd Judger && go run demo_sse.go

package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/criyle/go-judge/env"
	"github.com/criyle/go-judge/env/pool"
	"github.com/criyle/go-judge/filestore"
	"github.com/criyle/go-judge/worker"
	"go.uber.org/zap"
)

// ----- 终端 SSE 输出（带颜色）-----

type consoleWriter struct{}

func (c *consoleWriter) Write(p []byte) (int, error) { return os.Stdout.Write(p) }
func (c *consoleWriter) Header() http.Header          { return make(http.Header) }
func (c *consoleWriter) WriteHeader(int)              {}
func (c *consoleWriter) Flush()                       {}

func sse(event, color, jsonStr string) {
	fmt.Print(color)
	fmt.Printf("event: %s\n", event)
	fmt.Print("\033[0m")
	var v any
	json.Unmarshal([]byte(jsonStr), &v)
	b, _ := json.MarshalIndent(v, "  ", "  ")
	fmt.Printf("data: %s\n\n", b)
}

// ----- 主流程 -----

func main() {
	blue := "\033[1;34m"
	yellow := "\033[1;33m"
	green := "\033[1;32m"
	reset := "\033[0m"

	fmt.Println("╔══════════════════════════════════════════════╗")
	fmt.Println("║   oj-judger SSE 演示                        ║")
	fmt.Println("║   编译一次 → 逐点运行 → SSE 流式推送         ║")
	fmt.Println("╚══════════════════════════════════════════════╝")
	fmt.Println()

	// ── 准备数据 ──
	os.MkdirAll("/tmp/demo-tmp", 0755)
	defer os.RemoveAll("/tmp/demo-tmp")
	os.WriteFile("/tmp/demo-tmp/1.in", []byte("3 5\n"), 0644)
	os.WriteFile("/tmp/demo-tmp/1.out", []byte("8"), 0644)
	os.WriteFile("/tmp/demo-tmp/2.in", []byte("10 20\n"), 0644)
	os.WriteFile("/tmp/demo-tmp/2.out", []byte("30"), 0644)
	os.WriteFile("/tmp/demo-tmp/3.in", []byte("100 200\n"), 0644)
	os.WriteFile("/tmp/demo-tmp/3.out", []byte("300"), 0644)
	os.WriteFile("/tmp/demo-tmp/4.in", []byte("1 2\n"), 0644)
	os.WriteFile("/tmp/demo-tmp/4.out", []byte("3"), 0644)

	os.WriteFile("/tmp/demo-tmp/source.cpp", []byte(`#include <stdio.h>
int main() {
    int a, b;
    scanf("%d %d", &a, &b);
    printf("%d", a + b);
    return 0;
}`), 0644)

	// ── 初始化 Worker ──
	logger := zap.NewNop()
	b, _, _ := env.NewBuilder(env.Config{TmpFsParam: "size=128m,nr_inodes=4k"}, logger)
	envPool := pool.NewPool(b)
	fsDir := "/tmp/demo-fs"
	os.MkdirAll(fsDir, 0755)
	defer os.RemoveAll(fsDir)
	fs := filestore.NewFileLocalStore(fsDir)
	w := worker.New(worker.Config{
		FileStore:             fs,
		EnvironmentPool:       envPool,
		Parallelism:           1,
		WorkDir:               fsDir,
		TimeLimitTickInterval: 100 * time.Millisecond,
		ExtraMemoryLimit:      16 * 1024,
		OutputLimit:           256 * 1024 * 1024,
		CopyOutLimit:          256 * 1024 * 1024,
		OpenFileLimit:         256,
	})
	w.Start()
	defer w.Shutdown()

	// ════════════════════════════════════════════
	// 第 1 步：编译（一次）
	// ════════════════════════════════════════════
	sse("status", blue, `{"judgeStatus":"compiling"}`)

	compileCh, _ := w.Submit(context.Background(), &worker.Request{
		RequestID: "compile",
		Cmd: []worker.Cmd{{
			Args: []string{"/usr/bin/g++", "-O2", "-std=c++17", "source.cpp", "-o", "a.out"},
			Env:  []string{"PATH=/usr/bin:/bin"},
			Files: []worker.CmdFile{
				nil,
				&worker.Collector{Name: "stdout", Max: 256 * 1024},
				&worker.Collector{Name: "stderr", Max: 256 * 1024},
			},
			CopyIn: map[string]worker.CmdFile{
				"source.cpp": &worker.LocalFile{Src: "/tmp/demo-tmp/source.cpp"},
			},
			CPULimit:      10 * time.Second,
			ClockLimit:    20 * time.Second,
			MemoryLimit:   256 * 1024 * 1024,
			ProcLimit:     20,
			OutputLimit:   256 * 1024,
			CopyOutCached: []worker.CmdCopyOutFile{{Name: "a.out"}},
			CopyOutMax:    256 * 1024,
		}},
	})
	compileResult := <-compileCh

	if compileResult.Error != nil || compileResult.Results[0].ExitStatus != 0 {
		sse("final", green, `{"verdict":"CE","compileError":true}`)
		fmt.Printf("\n%s编译失败%s\n", green, reset)
		return
	}
	binaryID := compileResult.Results[0].FileIDs["a.out"]
	fmt.Printf("  编译完成 → 二进制存入 filestore, fileID=%s\n\n", binaryID)

	// ════════════════════════════════════════════
	// 第 2 步：逐测试点运行（共用编译产物）
	// ════════════════════════════════════════════
	type tc struct {
		idx int; in, out string; hidden bool
	}
	cases := []tc{
		{1, "1.in", "1.out", false},
		{2, "2.in", "2.out", false},
		{3, "3.in", "3.out", false},
		{4, "4.in", "4.out", true},
	}

	var maxTime, maxMem int
	finalVerdict := "AC"

	for i, tc := range cases {
		sse("status", blue,
			fmt.Sprintf(`{"judgeStatus":"running","done":%d,"total":%d}`, i, len(cases)))

		// 运行：仅 CopyIn 二进制（CachedFile）+ 输入（stdin）
		ch, _ := w.Submit(context.Background(), &worker.Request{
			RequestID: fmt.Sprintf("tc-%d", tc.idx),
			Cmd: []worker.Cmd{{
				Args: []string{"./a.out"},
				Env:  []string{"PATH=/usr/bin:/bin"},
				Files: []worker.CmdFile{
					&worker.LocalFile{Src: "/tmp/demo-tmp/" + tc.in},
					&worker.Collector{Name: "stdout", Max: 64 * 1024},
					&worker.Collector{Name: "stderr", Max: 64 * 1024},
				},
				CopyIn: map[string]worker.CmdFile{
					"a.out": &worker.CachedFile{FileID: binaryID},
				},
				CPULimit:   1 * time.Second,
				ClockLimit: 4 * time.Second,
				MemoryLimit: 256 * 1024 * 1024,
				ProcLimit:  20,
				OutputLimit: 64 * 1024,
				CopyOut:    []worker.CmdCopyOutFile{{Name: "stdout"}, {Name: "stderr"}},
				CopyOutMax: 64 * 1024,
			}},
		})
		rt := <-ch

		res := rt.Results[0]
		tMs := int(res.Time / time.Millisecond)
		mKb := int(res.Memory / 1024)
		if tMs > maxTime {
			maxTime = tMs
		}
		if mKb > maxMem {
			maxMem = mKb
		}

		// 判定
		var stdout string
		if f, ok := res.Files["stdout"]; ok && f != nil {
			d, _ := os.ReadFile(f.Name()); stdout = string(d); f.Close()
		}

		verdict := "AC"
		expected, _ := os.ReadFile("/tmp/demo-tmp/" + tc.out)
		if strings.TrimSpace(stdout) != strings.TrimSpace(string(expected)) {
			verdict = "WA"
			if finalVerdict == "AC" {
				finalVerdict = "WA"
			}
		}

		// 构造 SSE event:testcase
		var tcJSON string
		if (verdict == "WA" || verdict == "PE") && !tc.hidden {
			in, _ := os.ReadFile("/tmp/demo-tmp/" + tc.in)
			tcJSON = fmt.Sprintf(
				`{"tcIndex":%d,"verdict":"%s","timeMs":%d,"memoryKb":%d,"input":%q,"expected":%q,"output":%q}`,
				tc.idx, verdict, tMs, mKb,
				trim(string(in), 100), trim(string(expected), 100), trim(stdout, 100),
			)
		} else {
			tcJSON = fmt.Sprintf(
				`{"tcIndex":%d,"verdict":"%s","timeMs":%d,"memoryKb":%d}`,
				tc.idx, verdict, tMs, mKb,
			)
		}
		sse("testcase", yellow, tcJSON)
	}

	// ════════════════════════════════════════════
	// 第 3 步：汇总
	// ════════════════════════════════════════════
	sse("final", green,
		fmt.Sprintf(`{"verdict":"%s","totalTimeMs":%d,"maxMemoryKb":%d,"compileError":false}`,
			finalVerdict, maxTime, maxMem))

	fmt.Printf("\n%s━━━ 判题完成 — 编译一次，运行 %d 次 %s━━━\n", green, len(cases), reset)
}

func trim(s string, max int) string {
	s = strings.TrimSpace(s)
	if len(s) > max {
		return s[:max] + "..."
	}
	return s
}
