package judge

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"github.com/criyle/go-judge/envexec"
	"github.com/criyle/go-judge/internal/oj/compiler"
	"github.com/criyle/go-judge/internal/oj/model"
	"github.com/criyle/go-judge/internal/oj/sse"
	"github.com/criyle/go-judge/internal/oj/testcase"
	"github.com/criyle/go-judge/worker"
)

const (
	sandboxInput         = "std.in"
	sandboxSPJExe        = "spj"
	sandboxUserOut       = "user.out"
	compileArtifactLimit = 64 * 1024 * 1024
)

// Runner orchestrates the full judging pipeline.
type Runner struct {
	worker      worker.Worker
	registry    *compiler.Registry
	testcaseMgr *testcase.Manager
	tmpDir      string
}

func NewRunner(w worker.Worker, reg *compiler.Registry, tm *testcase.Manager, tmpDir string) *Runner {
	return &Runner{worker: w, registry: reg, testcaseMgr: tm, tmpDir: tmpDir}
}

// Run executes the full judging pipeline and streams results via SSE.
// Returns the final verdict for metrics recording.
func (r *Runner) Run(ctx context.Context, req *model.JudgeRequest, sseWriter *sse.Writer) string {
	if req.OutputLimitKb <= 0 {
		req.OutputLimitKb = 64 * 1024
	}
	stopOnFirstFailure := true
	if req.StopOnFirstFailure != nil {
		stopOnFirstFailure = *req.StopOnFirstFailure
	}

	lang, err := r.registry.Get(req.Language)
	if err != nil {
		sseWriter.WriteFinal(model.FinalSummary{Verdict: model.VerdictSE, Error: err.Error()})
		return model.VerdictSE
	}

	mate, err := r.testcaseMgr.LoadMate(req.TcID)
	if err != nil {
		sseWriter.WriteFinal(model.FinalSummary{Verdict: model.VerdictSE, Error: fmt.Sprintf("load testcase: %v", err)})
		return model.VerdictSE
	}

	workDir := filepath.Join(r.tmpDir, req.SubmissionID)
	if err := os.MkdirAll(workDir, 0755); err != nil {
		sseWriter.WriteFinal(model.FinalSummary{Verdict: model.VerdictSE, Error: fmt.Sprintf("create work dir: %v", err)})
		return model.VerdictSE
	}
	defer os.RemoveAll(workDir)

	// 1. 编译（一次）
	sseWriter.WriteStatus(model.StatusCompiling, 0, 0)

	srcFileName := lang.SourceFileName(req.SubmissionID)
	hostSrcPath := filepath.Join(workDir, srcFileName)
	if err := os.WriteFile(hostSrcPath, []byte(req.Source), 0644); err != nil {
		sseWriter.WriteFinal(model.FinalSummary{Verdict: model.VerdictSE, Error: fmt.Sprintf("write source: %v", err)})
		return model.VerdictSE
	}

	var binaryFileID string
	if lang.NeedsCompile() {
		var compileOutput string
		binaryFileID, compileOutput, err = r.compile(ctx, lang, hostSrcPath, srcFileName)
		if err != nil {
			// If the sandbox errored before the compiler could run (empty stderr),
			// surface the system error so it's visible instead of just an empty CE.
			output := truncateString(compileOutput, 16*1024)
			errMsg := err.Error()
			if output == "" {
				output = errMsg
			}
			sseWriter.WriteFinal(model.FinalSummary{
				Verdict: model.VerdictCE, CompileOutput: output, CompileError: true, Error: errMsg,
			})
			return model.VerdictCE
		}
	}

	// 2. 编译 SPJ（一次，如需要）— 来源改为 request body
	var spjBinaryID string
	if req.Checker == model.CheckerSPJ {
		spjLang, err := r.registry.Get(req.SpjLanguage)
		if err != nil {
			sseWriter.WriteFinal(model.FinalSummary{Verdict: model.VerdictSE, Error: fmt.Sprintf("SPJ language: %v", err)})
			return model.VerdictSE
		}
		spjSrcFileName := sandboxSPJExe + spjLang.FileExtension
		spjSrcPath := filepath.Join(workDir, spjSrcFileName)
		if err := os.WriteFile(spjSrcPath, []byte(req.SpjSource), 0644); err != nil {
			sseWriter.WriteFinal(model.FinalSummary{Verdict: model.VerdictSE, Error: fmt.Sprintf("write SPJ source: %v", err)})
			return model.VerdictSE
		}
		var spjCompileOutput string
		spjBinaryID, spjCompileOutput, err = r.compile(ctx, spjLang, spjSrcPath, spjSrcFileName)
		if err != nil {
			sseWriter.WriteFinal(model.FinalSummary{
				Verdict: model.VerdictSE, CompileOutput: truncateString(spjCompileOutput, 16*1024),
				Error: fmt.Sprintf("SPJ compile: %v", err),
			})
			return model.VerdictSE
		}
	}

	// 3. 逐测试点运行（复用编译产物）
	var (
		allResults   []model.TestcaseResult
		finalVerdict = model.VerdictAC
		maxTimeMs    int
		maxMemoryKb  int
		stopNow      bool
	)

	for i, tc := range mate.Testcases {
		// Check for context cancellation (timeout or caller disconnect)
		if ctx.Err() != nil {
			remaining := len(mate.Testcases) - i
			for j := 0; j < remaining; j++ {
				allResults = append(allResults, model.TestcaseResult{
					TcIndex: mate.Testcases[i+j].Index,
					Verdict: model.VerdictSKIPPED,
				})
			}
			sseWriter.WriteFinal(model.FinalSummary{
				Verdict: model.VerdictSE, Error: "judge cancelled: " + ctx.Err().Error(),
				Testcases: allResults,
			})
			return model.VerdictSE
		}

		if stopNow {
			allResults = append(allResults, model.TestcaseResult{TcIndex: tc.Index, Verdict: model.VerdictSKIPPED})
			continue
		}
		sseWriter.WriteStatus(model.StatusRunning, i, len(mate.Testcases))

		result := r.runTestcase(ctx, req, lang, mate, &tc, binaryFileID, hostSrcPath, srcFileName, workDir, spjBinaryID)
		allResults = append(allResults, result)

		if result.TimeMs > maxTimeMs {
			maxTimeMs = result.TimeMs
		}
		if result.MemoryKb > maxMemoryKb {
			maxMemoryKb = result.MemoryKb
		}
		if finalVerdict == model.VerdictAC && result.Verdict != model.VerdictAC {
			finalVerdict = result.Verdict
		}
		sseWriter.WriteTestcase(result)

		if stopOnFirstFailure && result.Verdict != model.VerdictAC && result.Verdict != model.VerdictPE {
			stopNow = true
		}
	}

	sseWriter.WriteFinal(model.FinalSummary{
		Verdict: finalVerdict, TotalTimeMs: maxTimeMs, MaxMemoryKb: maxMemoryKb,
		CompileOutput: "", CompileError: false, Testcases: allResults,
	})
	return finalVerdict
}

// RunInline compiles source once, then runs it against every inline testcase in order.
// Results are streamed via SSE (event:testcase for each, event:final for the summary).
func (r *Runner) RunInline(ctx context.Context, req *model.RunRequest, sseWriter *sse.Writer) string {
	if req.OutputLimitKb <= 0 {
		req.OutputLimitKb = 64 * 1024
	}
	if req.Checker == "" {
		req.Checker = model.CheckerStandard
	}

	lang, err := r.registry.Get(req.Language)
	if err != nil {
		sseWriter.WriteFinal(model.FinalSummary{Verdict: model.VerdictSE, Error: err.Error()})
		return model.VerdictSE
	}

	workDir := filepath.Join(r.tmpDir, req.RunID)
	if err := os.MkdirAll(workDir, 0755); err != nil {
		sseWriter.WriteFinal(model.FinalSummary{Verdict: model.VerdictSE, Error: fmt.Sprintf("create work dir: %v", err)})
		return model.VerdictSE
	}
	defer os.RemoveAll(workDir)

	sseWriter.WriteStatus(model.StatusCompiling, 0, len(req.Testcases))

	srcFileName := lang.SourceFileName(req.RunID)
	hostSrcPath := filepath.Join(workDir, srcFileName)
	if err := os.WriteFile(hostSrcPath, []byte(req.Source), 0644); err != nil {
		sseWriter.WriteFinal(model.FinalSummary{Verdict: model.VerdictSE, Error: fmt.Sprintf("write source: %v", err)})
		return model.VerdictSE
	}

	var binaryFileID string
	if lang.NeedsCompile() {
		var compileOutput string
		binaryFileID, compileOutput, err = r.compile(ctx, lang, hostSrcPath, srcFileName)
		if err != nil {
			output := truncateString(compileOutput, 16*1024)
			errMsg := err.Error()
			if output == "" {
				output = errMsg
			}
			sseWriter.WriteFinal(model.FinalSummary{
				Verdict: model.VerdictCE, CompileOutput: output, CompileError: true, Error: errMsg,
			})
			return model.VerdictCE
		}
	}

	// Compile SPJ once if needed (source from request body)
	var spjBinaryID string
	if req.Checker == model.CheckerSPJ {
		spjLang, err := r.registry.Get(req.SpjLanguage)
		if err != nil {
			sseWriter.WriteFinal(model.FinalSummary{Verdict: model.VerdictSE, Error: fmt.Sprintf("SPJ language: %v", err)})
			return model.VerdictSE
		}
		spjSrcFileName := sandboxSPJExe + spjLang.FileExtension
		spjSrcPath := filepath.Join(workDir, spjSrcFileName)
		if err := os.WriteFile(spjSrcPath, []byte(req.SpjSource), 0644); err != nil {
			sseWriter.WriteFinal(model.FinalSummary{Verdict: model.VerdictSE, Error: fmt.Sprintf("write SPJ source: %v", err)})
			return model.VerdictSE
		}
		var spjCompileOutput string
		spjBinaryID, spjCompileOutput, err = r.compile(ctx, spjLang, spjSrcPath, spjSrcFileName)
		if err != nil {
			sseWriter.WriteFinal(model.FinalSummary{
				Verdict: model.VerdictSE, CompileOutput: truncateString(spjCompileOutput, 16*1024),
				Error: fmt.Sprintf("SPJ compile: %v", err),
			})
			return model.VerdictSE
		}
	}

	var (
		allResults   []model.TestcaseResult
		finalVerdict = model.VerdictAC
		maxTimeMs    int
		maxMemoryKb  int
	)

	for i, tc := range req.Testcases {
		if ctx.Err() != nil {
			// Context cancelled — mark remaining as skipped
			for j := i; j < len(req.Testcases); j++ {
				allResults = append(allResults, model.TestcaseResult{
					TcIndex: j + 1, Verdict: model.VerdictSKIPPED,
				})
			}
			sseWriter.WriteFinal(model.FinalSummary{
				Verdict: model.VerdictSE, Error: "run cancelled: " + ctx.Err().Error(),
				Testcases: allResults,
			})
			return model.VerdictSE
		}

		sseWriter.WriteStatus(model.StatusRunning, i, len(req.Testcases))

		result := r.runSingleInline(ctx, req, lang, binaryFileID, hostSrcPath, srcFileName, &tc, i+1, workDir, spjBinaryID)
		allResults = append(allResults, result)
		sseWriter.WriteTestcase(result)

		if result.TimeMs > maxTimeMs {
			maxTimeMs = result.TimeMs
		}
		if result.MemoryKb > maxMemoryKb {
			maxMemoryKb = result.MemoryKb
		}
		if finalVerdict == model.VerdictAC && result.Verdict != model.VerdictAC {
			finalVerdict = result.Verdict
		}
	}

	sseWriter.WriteFinal(model.FinalSummary{
		Verdict:       finalVerdict,
		TotalTimeMs:   maxTimeMs,
		MaxMemoryKb:   maxMemoryKb,
		CompileOutput: "",
		CompileError:  false,
		Testcases:     allResults,
	})
	return finalVerdict
}

// CompileOnly compiles source without running it.
// Returns OK on success, CE on compile failure, SE on judger-internal error.
// The compiled binary, if any, is left in the filestore with its 30min TTL for automatic cleanup.
func (r *Runner) CompileOnly(ctx context.Context, req model.CompileRequest) model.CompileResponse {
	lang, err := r.registry.Get(req.Language)
	if err != nil {
		return model.CompileResponse{Verdict: model.VerdictSE, Error: err.Error()}
	}

	// Interpreted languages need no compilation.
	if !lang.NeedsCompile() {
		return model.CompileResponse{Verdict: model.VerdictOK}
	}

	// Create a host temp dir for the source file. Mirrors Run's layout.
	workDir, err := os.MkdirTemp(r.tmpDir, "compile-*")
	if err != nil {
		return model.CompileResponse{Verdict: model.VerdictSE, Error: fmt.Sprintf("create work dir: %v", err)}
	}
	defer os.RemoveAll(workDir)

	srcFileName := lang.SourceFileName("compile-only")
	hostSrcPath := filepath.Join(workDir, srcFileName)
	if err := os.WriteFile(hostSrcPath, []byte(req.Source), 0644); err != nil {
		return model.CompileResponse{Verdict: model.VerdictSE, Error: fmt.Sprintf("write source: %v", err)}
	}

	// Reuse the same sandboxed compile used by /api/judge and /api/run.
	// Limits come from the language definition (CompileCPULimitMs / CompileMemoryMb).
	_, compileOutput, cerr := r.compile(ctx, lang, hostSrcPath, srcFileName)
	output := truncateString(compileOutput, 16*1024)

	if cerr != nil {
		errMsg := cerr.Error()
		// If the sandbox errored before the compiler could run (empty stderr),
		// surface the system error so it's visible instead of just an empty CE.
		if output == "" {
			output = errMsg
		}
		return model.CompileResponse{Verdict: model.VerdictCE, CompileOutput: output, Error: errMsg}
	}

	return model.CompileResponse{Verdict: model.VerdictOK, CompileOutput: output}
}

// compile compiles source in the sandbox, stores binary in filestore via CopyOutCached,
// and returns the file ID for later reference via CachedFile.
func (r *Runner) compile(ctx context.Context, lang compiler.LanguageDef, hostSrcPath, srcFileName string) (fileID string, compileOutput string, err error) {
	exeName := lang.ExeFileName("a.out")

	cmd := lang.BuildCompileCommand(srcFileName, exeName)
	if len(cmd) == 0 {
		return "", "", fmt.Errorf("no compile command for language %s", lang.Key)
	}
	cmd = resolveCmd(cmd)

	compileReq := &worker.Request{
		RequestID: "compile",
		Cmd: []worker.Cmd{{
			Args: cmd,
			Env:  sandboxEnv(lang, true),
			Files: []worker.CmdFile{
				&worker.MemoryFile{Content: nil},
				&worker.Collector{Name: "stdout", Max: 256 * 1024},
				&worker.Collector{Name: "stderr", Max: 256 * 1024},
			},
			CopyIn: map[string]worker.CmdFile{
				srcFileName: &worker.LocalFile{Src: hostSrcPath},
			},
			CPULimit:      time.Duration(lang.CompileCPULimitMs) * time.Millisecond,
			ClockLimit:    time.Duration(lang.CompileCPULimitMs) * 2 * time.Millisecond,
			MemoryLimit:   envexec.Size(lang.CompileMemoryMb) * 1024 * 1024,
			ProcLimit:     uint64(lang.CompileProcLimit),
			OutputLimit:   compileArtifactLimit,
			CopyOutCached: []worker.CmdCopyOutFile{{Name: exeName}},
			CopyOutMax:    compileArtifactLimit,
		}},
	}

	rtCh, _ := r.worker.Submit(ctx, compileReq)
	rt := <-rtCh
	if rt.Error != nil {
		return "", "", fmt.Errorf("compile: %w", rt.Error)
	}
	if len(rt.Results) == 0 {
		return "", "", fmt.Errorf("compile: no results")
	}

	res := rt.Results[0]

	// Collect stderr for CE reporting
	if f, ok := res.Files["stderr"]; ok && f != nil {
		data, _ := readCloseRemove(f)
		compileOutput = string(data)
	}
	if f, ok := res.Files["stdout"]; ok && f != nil {
		_, _ = readCloseRemove(f)
	}

	if res.Status != envexec.StatusAccepted || res.ExitStatus != 0 {
		return "", compileOutput, fmt.Errorf("compile failed: exit %d, status %s%s", res.ExitStatus, res.Status, resultDetails(res))
	}

	// Binary stored in filestore via CopyOutCached → accessible by file ID
	id, ok := res.FileIDs[exeName]
	if !ok || id == "" {
		return "", compileOutput, fmt.Errorf("compile: binary not produced (CopyOutCached)")
	}
	return id, compileOutput, nil
}

// runTestcase runs the compiled artifact against one test case in the sandbox.
func (r *Runner) runTestcase(
	ctx context.Context,
	req *model.JudgeRequest,
	lang compiler.LanguageDef,
	mate *model.MateJson,
	tc *model.TestcaseMeta,
	binaryFileID string,
	hostSrcPath, srcFileName, workDir, spjBinaryID string,
) model.TestcaseResult {
	result := model.TestcaseResult{TcIndex: tc.Index}

	// CopyIn: binary (from filestore) or source (interpreted)
	copyIn := make(map[string]worker.CmdFile)
	exeName := lang.ExeFileName("a.out")

	if lang.NeedsCompile() {
		if binaryFileID == "" {
			result.Verdict = model.VerdictSE
			return result
		}
		copyIn[exeName] = &worker.CachedFile{FileID: binaryFileID}
	} else {
		// Interpreted: copy source directly
		copyIn[srcFileName] = &worker.LocalFile{Src: hostSrcPath}
	}

	// Build run command and resolve full paths
	runCmd := lang.BuildRunCommand(srcFileName, exeName, req.MemoryLimitMb)
	runCmd = resolveCmd(runCmd)

	// 实际时限/内存：应用语言倍率与额外内存（registry 中定义，后端已按原始值传入）
	effectiveTimeMs := int(float64(req.TimeLimitMs) * lang.TimeMultiplier)
	effectiveMemMb := req.MemoryLimitMb + lang.MemoryExtraMb

	// Test case input → stdin
	inputPath := r.testcaseMgr.FilePath(req.TcID, tc.InputFile)

	runReq := &worker.Request{
		RequestID: fmt.Sprintf("tc-%d", tc.Index),
		Cmd: []worker.Cmd{{
			Args: runCmd,
			Env:  sandboxEnv(lang, false),
			Files: []worker.CmdFile{
				&worker.LocalFile{Src: inputPath},                                              // stdin
				&worker.Collector{Name: "stdout", Max: envexec.Size(req.OutputLimitKb) * 1024}, // stdout
				&worker.Collector{Name: "stderr", Max: 64 * 1024},                              // stderr
			},
			CopyIn:        copyIn,
			CPULimit:      time.Duration(effectiveTimeMs) * time.Millisecond,
			ClockLimit:    time.Duration(effectiveTimeMs)*2*time.Millisecond + 2*time.Second,
			MemoryLimit:   envexec.Size(effectiveMemMb) * 1024 * 1024,
			StackLimit:    envexec.Size(effectiveMemMb) * 1024 * 1024,
			OutputLimit:   envexec.Size(req.OutputLimitKb) * 1024,
			ProcLimit:     runProcLimit(lang),
			OpenFileLimit: 256,
			CopyOut:       []worker.CmdCopyOutFile{{Name: "stdout"}, {Name: "stderr"}},
			CopyOutMax:    uint64(req.OutputLimitKb) * 1024,
		}},
	}

	rtCh, _ := r.worker.Submit(ctx, runReq)
	rt := <-rtCh
	if rt.Error != nil {
		result.Verdict = model.VerdictSE
		result.Output = truncateString(rt.Error.Error(), 256)
		return result
	}
	if len(rt.Results) == 0 {
		result.Verdict = model.VerdictSE
		return result
	}

	res := rt.Results[0]

	// Extract stdout/stderr
	var stdout, stderr []byte
	if f, ok := res.Files["stdout"]; ok && f != nil {
		stdout, _ = readCloseRemove(f)
	}
	if f, ok := res.Files["stderr"]; ok && f != nil {
		stderr, _ = readCloseRemove(f)
	}

	result.TimeMs = int(res.Time / time.Millisecond)
	result.MemoryKb = int(res.Memory / 1024)
	es := res.ExitStatus
	result.ExitStatus = &es

	// Map go-judge status to OJ verdict
	cpuLimit := time.Duration(req.TimeLimitMs) * time.Millisecond
	clockLimit := time.Duration(req.TimeLimitMs)*2*time.Millisecond + 2*time.Second
	mapped := mapVerdict(res, cpuLimit, clockLimit)
	if mapped != "" {
		result.Verdict = mapped
		if mapped == model.VerdictSE {
			result.Output = truncateString(resultDetails(res), 256)
		}
		if res.Status == envexec.StatusSignalled {
			sig := res.ExitStatus
			result.Signal = &sig
		}
		return result
	}

	// Checker comparison — checker type comes from request body, not mate.json
	if req.Checker == model.CheckerSPJ {
		result.Verdict, _ = r.runSPJ(ctx, req, tc, stdout, workDir, spjBinaryID)
	} else {
		checker := NewChecker(req.Checker)
		expectedOutput, err := r.testcaseMgr.ReadFile(req.TcID, tc.OutputFile)
		if err != nil {
			result.Verdict = model.VerdictSE
			return result
		}
		result.Verdict, _ = checker.Compare(stdout, expectedOutput)
	}

	// Attach debug info for WA/PE on non-hidden test cases
	if (result.Verdict == model.VerdictWA || result.Verdict == model.VerdictPE) && !tc.Hidden {
		inputData, _ := r.testcaseMgr.ReadFile(req.TcID, tc.InputFile)
		expectedData, _ := r.testcaseMgr.ReadFile(req.TcID, tc.OutputFile)
		result.Input = truncateString(string(inputData), 256)
		result.Expected = truncateString(string(expectedData), 256)
		result.Output = truncateString(string(stdout), 256)
	}

	_ = stderr
	return result
}

// runSingleInline runs the compiled artifact against one inline test case.
func (r *Runner) runSingleInline(
	ctx context.Context,
	req *model.RunRequest,
	lang compiler.LanguageDef,
	binaryFileID string,
	hostSrcPath, srcFileName string,
	tc *model.RunTestCase,
	tcIndex int,
	workDir, spjBinaryID string,
) model.TestcaseResult {
	result := model.TestcaseResult{TcIndex: tcIndex}

	copyIn := make(map[string]worker.CmdFile)
	exeName := lang.ExeFileName("a.out")
	if lang.NeedsCompile() {
		if binaryFileID == "" {
			result.Verdict = model.VerdictSE
			return result
		}
		copyIn[exeName] = &worker.CachedFile{FileID: binaryFileID}
	} else {
		copyIn[srcFileName] = &worker.LocalFile{Src: hostSrcPath}
	}

	runCmd := lang.BuildRunCommand(srcFileName, exeName, req.MemoryLimitMb)
	runCmd = resolveCmd(runCmd)

	runReq := &worker.Request{
		RequestID: fmt.Sprintf("run-inline-%d", tcIndex),
		Cmd: []worker.Cmd{{
			Args: runCmd,
			Env:  sandboxEnv(lang, false),
			Files: []worker.CmdFile{
				&worker.MemoryFile{Content: []byte(tc.Input)},
				&worker.Collector{Name: "stdout", Max: envexec.Size(req.OutputLimitKb) * 1024},
				&worker.Collector{Name: "stderr", Max: 64 * 1024},
			},
			CopyIn:        copyIn,
			CPULimit:      time.Duration(req.TimeLimitMs) * time.Millisecond,
			ClockLimit:    time.Duration(req.TimeLimitMs)*2*time.Millisecond + 2*time.Second,
			MemoryLimit:   envexec.Size(req.MemoryLimitMb) * 1024 * 1024,
			StackLimit:    envexec.Size(req.MemoryLimitMb) * 1024 * 1024,
			OutputLimit:   envexec.Size(req.OutputLimitKb) * 1024,
			ProcLimit:     runProcLimit(lang),
			OpenFileLimit: 256,
			CopyOut:       []worker.CmdCopyOutFile{{Name: "stdout"}, {Name: "stderr"}},
			CopyOutMax:    uint64(req.OutputLimitKb) * 1024,
		}},
	}

	rtCh, _ := r.worker.Submit(ctx, runReq)
	rt := <-rtCh
	if rt.Error != nil {
		result.Verdict = model.VerdictSE
		result.Output = truncateString(rt.Error.Error(), 256)
		return result
	}
	if len(rt.Results) == 0 {
		result.Verdict = model.VerdictSE
		return result
	}

	res := rt.Results[0]
	var stdout, stderr []byte
	if f, ok := res.Files["stdout"]; ok && f != nil {
		stdout, _ = readCloseRemove(f)
	}
	if f, ok := res.Files["stderr"]; ok && f != nil {
		stderr, _ = readCloseRemove(f)
	}

	result.TimeMs = int(res.Time / time.Millisecond)
	result.MemoryKb = int(res.Memory / 1024)
	es := res.ExitStatus
	result.ExitStatus = &es
	result.Input = truncateString(tc.Input, 256)
	result.Output = truncateString(string(stdout), 256)
	result.Stderr = truncateString(string(stderr), 256)
	if tc.ExpectedOutput != "" {
		result.Expected = truncateString(tc.ExpectedOutput, 256)
	}

	cpuLimit := time.Duration(req.TimeLimitMs) * time.Millisecond
	clockLimit := time.Duration(req.TimeLimitMs)*2*time.Millisecond + 2*time.Second
	mapped := mapVerdict(res, cpuLimit, clockLimit)
	if mapped != "" {
		result.Verdict = mapped
		if mapped == model.VerdictSE {
			result.Output = truncateString(resultDetails(res), 256)
		}
		if res.Status == envexec.StatusSignalled {
			sig := res.ExitStatus
			result.Signal = &sig
		}
		return result
	}

	if tc.ExpectedOutput == "" {
		result.Verdict = model.VerdictAC
		return result
	}

	if req.Checker == model.CheckerSPJ {
		// Inline SPJ: write expected output to a temp file, run SPJ
		result.Verdict, _ = r.runSPJInline(ctx, req, tc, stdout, workDir, spjBinaryID)
	} else {
		checker := NewChecker(req.Checker)
		result.Verdict, _ = checker.Compare(stdout, []byte(tc.ExpectedOutput))
	}
	return result
}

// runSPJInline runs the special judge program for an inline (run) test case.
// Answer comes from tc.ExpectedOutput (written to a temp file for SPJ to read).
func (r *Runner) runSPJInline(ctx context.Context, req *model.RunRequest, tc *model.RunTestCase, userOutput []byte, workDir, spjBinaryID string) (string, string) {
	hostUserOutPath := filepath.Join(workDir, sandboxUserOut)
	if err := os.WriteFile(hostUserOutPath, userOutput, 0644); err != nil {
		return model.VerdictSE, fmt.Sprintf("write user output: %v", err)
	}

	hostAnswerPath := filepath.Join(workDir, "answer.out")
	if err := os.WriteFile(hostAnswerPath, []byte(tc.ExpectedOutput), 0644); err != nil {
		return model.VerdictSE, fmt.Sprintf("write answer: %v", err)
	}

	// SPJ input: write tc.Input to a temp file
	inputPath := filepath.Join(workDir, sandboxInput)
	if err := os.WriteFile(inputPath, []byte(tc.Input), 0644); err != nil {
		return model.VerdictSE, fmt.Sprintf("write input: %v", err)
	}

	var spjFile worker.CmdFile
	if spjBinaryID != "" {
		spjFile = &worker.CachedFile{FileID: spjBinaryID}
	} else {
		spjFile = &worker.LocalFile{Src: filepath.Join(workDir, sandboxSPJExe)}
	}

	spjReq := &worker.Request{
		RequestID: fmt.Sprintf("spj-inline-%s", req.RunID),
		Cmd: []worker.Cmd{{
			Args: []string{"./" + sandboxSPJExe, sandboxInput, sandboxUserOut, "answer.out"},
			Env:  sandboxEnv(compiler.LanguageDef{}, false),
			Files: []worker.CmdFile{
				&worker.MemoryFile{Content: nil},
				&worker.Collector{Name: "stdout", Max: 64 * 1024},
				&worker.Collector{Name: "stderr", Max: 64 * 1024},
			},
			CopyIn: map[string]worker.CmdFile{
				sandboxSPJExe:  spjFile,
				sandboxInput:   &worker.LocalFile{Src: inputPath},
				sandboxUserOut: &worker.LocalFile{Src: hostUserOutPath},
				"answer.out":   &worker.LocalFile{Src: hostAnswerPath},
			},
			CPULimit:    time.Duration(req.TimeLimitMs) * 3 * time.Millisecond,
			ClockLimit:  time.Duration(req.TimeLimitMs)*3*time.Millisecond + 2*time.Second,
			MemoryLimit: 512 * 1024 * 1024,
			ProcLimit:   20, OutputLimit: 64 * 1024,
			CopyOut:     []worker.CmdCopyOutFile{{Name: "stdout"}, {Name: "stderr"}},
			CopyOutMax:  64 * 1024,
		}},
	}

	rtCh, _ := r.worker.Submit(ctx, spjReq)
	rt := <-rtCh
	if rt.Error != nil {
		return model.VerdictSE, fmt.Sprintf("SPJ: %v", rt.Error)
	}
	if len(rt.Results) == 0 {
		return model.VerdictSE, "SPJ: no results"
	}

	res := rt.Results[0]
	if res.Status != envexec.StatusAccepted || res.ExitStatus != 0 {
		return model.VerdictSE, fmt.Sprintf("SPJ failed: status=%s exit=%d", res.Status, res.ExitStatus)
	}

	var spjOutput string
	if f, ok := res.Files["stdout"]; ok && f != nil {
		data, _ := readCloseRemove(f)
		spjOutput = string(data)
	}
	if f, ok := res.Files["stderr"]; ok && f != nil {
		_, _ = readCloseRemove(f)
	}

	lines := normalizeLines([]byte(spjOutput))
	if len(lines) == 0 {
		return model.VerdictSE, "SPJ produced no output"
	}

	verdict := strings.TrimSpace(lines[0])
	detail := ""
	if len(lines) > 1 {
		detail = strings.Join(lines[1:], "\n")
	}

	switch verdict {
	case model.VerdictAC, model.VerdictWA, model.VerdictPE:
		return verdict, detail
	default:
		return model.VerdictSE, fmt.Sprintf("SPJ unknown verdict: %s", verdict)
	}
}

// runSPJ runs the special judge program against a single test case.
func (r *Runner) runSPJ(ctx context.Context, req *model.JudgeRequest, tc *model.TestcaseMeta, userOutput []byte, workDir, spjBinaryID string) (string, string) {
	// Write user output to a temp file for SPJ to read
	hostUserOutPath := filepath.Join(workDir, sandboxUserOut)
	if err := os.WriteFile(hostUserOutPath, userOutput, 0644); err != nil {
		return model.VerdictSE, fmt.Sprintf("write user output: %v", err)
	}

	inputPath := r.testcaseMgr.FilePath(req.TcID, tc.InputFile)
	answerPath := r.testcaseMgr.FilePath(req.TcID, tc.OutputFile)

	// SPJ binary: from filestore (CachedFile) or host path (LocalFile fallback)
	var spjFile worker.CmdFile
	if spjBinaryID != "" {
		spjFile = &worker.CachedFile{FileID: spjBinaryID}
	} else {
		spjFile = &worker.LocalFile{Src: filepath.Join(workDir, sandboxSPJExe)}
	}

	spjReq := &worker.Request{
		RequestID: fmt.Sprintf("spj-%d", tc.Index),
		Cmd: []worker.Cmd{{
			Args: []string{"./" + sandboxSPJExe, sandboxInput, sandboxUserOut, "answer.out"},
			Env:  sandboxEnv(compiler.LanguageDef{}, false),
			Files: []worker.CmdFile{
				&worker.MemoryFile{Content: nil},
				&worker.Collector{Name: "stdout", Max: 64 * 1024},
				&worker.Collector{Name: "stderr", Max: 64 * 1024},
			},
			CopyIn: map[string]worker.CmdFile{
				sandboxSPJExe:  spjFile,
				sandboxInput:   &worker.LocalFile{Src: inputPath},
				sandboxUserOut: &worker.LocalFile{Src: hostUserOutPath},
				"answer.out":   &worker.LocalFile{Src: answerPath},
			},
			CPULimit:    time.Duration(req.TimeLimitMs) * 3 * time.Millisecond,
			ClockLimit:  time.Duration(req.TimeLimitMs)*3*time.Millisecond + 2*time.Second,
			MemoryLimit: 512 * 1024 * 1024,
			ProcLimit:   20, OutputLimit: 64 * 1024,
			CopyOut:    []worker.CmdCopyOutFile{{Name: "stdout"}, {Name: "stderr"}},
			CopyOutMax: 64 * 1024,
		}},
	}

	rtCh, _ := r.worker.Submit(ctx, spjReq)
	rt := <-rtCh
	if rt.Error != nil {
		return model.VerdictSE, fmt.Sprintf("SPJ: %v", rt.Error)
	}
	if len(rt.Results) == 0 {
		return model.VerdictSE, "SPJ: no results"
	}

	res := rt.Results[0]
	if res.Status != envexec.StatusAccepted || res.ExitStatus != 0 {
		return model.VerdictSE, fmt.Sprintf("SPJ failed: status=%s exit=%d", res.Status, res.ExitStatus)
	}

	// SPJ stdout: first line = verdict, rest = detail
	var spjOutput string
	if f, ok := res.Files["stdout"]; ok && f != nil {
		data, _ := readCloseRemove(f)
		spjOutput = string(data)
	}
	if f, ok := res.Files["stderr"]; ok && f != nil {
		_, _ = readCloseRemove(f)
	}

	lines := normalizeLines([]byte(spjOutput))
	if len(lines) == 0 {
		return model.VerdictSE, "SPJ produced no output"
	}

	verdict := strings.TrimSpace(lines[0])
	detail := ""
	if len(lines) > 1 {
		detail = strings.Join(lines[1:], "\n")
	}

	switch verdict {
	case model.VerdictAC, model.VerdictWA, model.VerdictPE:
		return verdict, detail
	default:
		return model.VerdictSE, fmt.Sprintf("SPJ unknown verdict: %s", verdict)
	}
}

// mapVerdict maps go-judge result status to OJ verdict.
// Returns empty string if program exited cleanly (needs checker comparison).
func mapVerdict(res worker.Result, cpuLimit, clockLimit time.Duration) string {
	switch res.Status {
	case envexec.StatusAccepted:
		if res.ExitStatus == 0 {
			return "" // needs checker comparison
		}
		return model.VerdictRE

	case envexec.StatusNonzeroExitStatus:
		return model.VerdictRE

	case envexec.StatusTimeLimitExceeded:
		// False TLE: killed by signal, not actual timeout
		if res.ExitStatus != 0 && res.Time < cpuLimit && res.RunTime < clockLimit {
			return model.VerdictRE
		}
		return model.VerdictTLE

	case envexec.StatusMemoryLimitExceeded:
		return model.VerdictMLE

	case envexec.StatusOutputLimitExceeded:
		return model.VerdictOLE

	case envexec.StatusSignalled:
		return model.VerdictRE

	case envexec.StatusFileError, envexec.StatusInternalError:
		return model.VerdictSE

	default:
		return model.VerdictSE
	}
}

func resultDetails(res worker.Result) string {
	var parts []string
	if res.Error != "" {
		parts = append(parts, "error="+res.Error)
	}
	for _, fe := range res.FileError {
		parts = append(parts, fmt.Sprintf("fileError{name=%q,type=%s,message=%q}", fe.Name, fe.Type, fe.Message))
	}
	if len(parts) == 0 {
		return ""
	}
	return ": " + strings.Join(parts, "; ")
}

// resolveCmd resolves the first argument to an absolute path using the host's PATH.
// Required because the sandbox environment does not perform PATH lookup.
func resolveCmd(args []string) []string {
	if len(args) == 0 {
		return args
	}
	if filepath.IsAbs(args[0]) {
		return args
	}
	if resolved, err := exec.LookPath(args[0]); err == nil {
		result := make([]string, len(args))
		result[0] = resolved
		copy(result[1:], args[1:])
		return result
	}
	return args
}

func truncateString(s string, maxLen int) string {
	if len(s) > maxLen {
		return s[:maxLen] + "..."
	}
	return s
}

func runProcLimit(lang compiler.LanguageDef) uint64 {
	switch lang.Key {
	case "java21":
		return 80
	case "go":
		return 50
	default:
		return 20
	}
}

func sandboxEnv(lang compiler.LanguageDef, compile bool) []string {
	env := []string{
		"PATH=/usr/bin:/bin:/usr/local/bin",
		"HOME=/tmp",
		"TMPDIR=/tmp",
	}
	if compile && lang.Key == "go" {
		env = append(env,
			"CGO_ENABLED=0",
			"GO111MODULE=off",
			"GOENV=off",
			"GOCACHE=/tmp/go-build-cache",
			"GOPATH=/tmp/go",
			"GOMODCACHE=/tmp/go/pkg/mod",
		)
	}
	return env
}

func readCloseRemove(f *os.File) ([]byte, error) {
	name := f.Name()
	data, err := os.ReadFile(name)
	closeErr := f.Close()
	removeErr := os.Remove(name)
	if err != nil {
		return data, err
	}
	if closeErr != nil {
		return data, closeErr
	}
	return data, removeErr
}
