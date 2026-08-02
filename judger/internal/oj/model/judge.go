package model

// JudgeRequest is the request body for POST /api/judge.
type JudgeRequest struct {
	TcID               string `json:"tcId"                binding:"required"`
	SubmissionID       string `json:"submissionId"        binding:"required"`
	Source             string `json:"source"              binding:"required"`
	Language           string `json:"language"            binding:"required"`
	TimeLimitMs        int    `json:"timeLimitMs"         binding:"required"`
	MemoryLimitMb      int    `json:"memoryLimitMb"       binding:"required"`
	OutputLimitKb      int    `json:"outputLimitKb"`
	StopOnFirstFailure *bool  `json:"stopOnFirstFailure"`
	// Checker is the comparison strategy: "standard" | "strict" | "spj".
	// When "spj", SpjLanguage and SpjSource must be provided.
	Checker     string `json:"checker"`
	SpjLanguage string `json:"spjLanguage"`
	SpjSource   string `json:"spjSource"`
}

// RunTestCase is a single inline test case for POST /api/run.
type RunTestCase struct {
	Input          string `json:"input"`
	ExpectedOutput string `json:"expectedOutput"`
}

// RunRequest is the request body for POST /api/run.
// It compiles source once and runs it against every testcase in order.
type RunRequest struct {
	RunID         string        `json:"runId"`
	Source        string        `json:"source"              binding:"required"`
	Language      string        `json:"language"            binding:"required"`
	Testcases     []RunTestCase `json:"testcases"           binding:"required,min=1"`
	Checker       string        `json:"checker"`
	TimeLimitMs   int           `json:"timeLimitMs"         binding:"required"`
	MemoryLimitMb int           `json:"memoryLimitMb"       binding:"required"`
	OutputLimitKb int           `json:"outputLimitKb"`
	// SpjLanguage and SpjSource are required when Checker == "spj".
	SpjLanguage string `json:"spjLanguage"`
	SpjSource   string `json:"spjSource"`
}

// CompileRequest is the request body for POST /api/compile.
type CompileRequest struct {
	Source   string `json:"source"`
	Language string `json:"language"`
}

// CompileResponse is the response body for POST /api/compile, wrapped in an SSE event:final.
type CompileResponse struct {
	Verdict       string `json:"verdict"`        // "OK" | "CE" | "SE"
	CompileOutput string `json:"compileOutput"`  // compiler stderr/stdout (CE only)
	Error         string `json:"error"`          // judger internal error string (SE only)
}

// TestcaseResult is the result of a single test case, sent via SSE event:testcase.
type TestcaseResult struct {
	TcIndex    int    `json:"tcIndex"`
	Verdict    string `json:"verdict"`
	TimeMs     int    `json:"timeMs"`
	MemoryKb   int    `json:"memoryKb"`
	ExitStatus *int   `json:"exitStatus,omitempty"`
	Signal     *int   `json:"signal,omitempty"`
	Input      string `json:"input,omitempty"`
	Expected   string `json:"expected,omitempty"`
	Output     string `json:"output,omitempty"`
	Stderr     string `json:"stderr,omitempty"`
}

// FinalSummary is sent via SSE event:final.
type FinalSummary struct {
	Verdict       string           `json:"verdict"`
	TotalTimeMs   int              `json:"totalTimeMs"`
	MaxMemoryKb   int              `json:"maxMemoryKb"`
	CompileOutput string           `json:"compileOutput"`
	CompileError  bool             `json:"compileError"`
	Error         string           `json:"error,omitempty"`
	Testcases     []TestcaseResult `json:"testcases"`
}

// StatusEvent is sent via SSE event:status.
type StatusEvent struct {
	JudgeStatus string `json:"judgeStatus"`
	Done        int    `json:"done,omitempty"`
	Total       int    `json:"total,omitempty"`
}

// Verdict constants.
const (
	VerdictOK      = "OK" // compile-only success
	VerdictAC      = "AC"
	VerdictWA      = "WA"
	VerdictTLE     = "TLE"
	VerdictMLE     = "MLE"
	VerdictRE      = "RE"
	VerdictCE      = "CE"
	VerdictPE      = "PE"
	VerdictOLE     = "OLE"
	VerdictSE      = "SE"
	VerdictSKIPPED = "SKIPPED"
)

// Judge status constants.
const (
	StatusCompiling = "compiling"
	StatusRunning   = "running"
	StatusFinished  = "finished"
	StatusFailed    = "failed"
)
