package model

// MateJson is the metadata file uploaded alongside testcase.
// It now only carries testcase file entries; checker/SPJ config is passed
// via the judge/run request body (see model.JudgeRequest / RunRequest).
type MateJson struct {
	Version   int            `json:"version"`
	Testcases []TestcaseMeta `json:"testcases"`
	// Checker and SPJ are kept for backward compatibility with already-uploaded
	// mate.json files but are no longer read by the runner.
	Checker CheckerMeta `json:"checker,omitempty"`
	SPJ     *SPJMeta    `json:"spj,omitempty"`
}

// TestcaseMeta describes a single test case in mate.json.
type TestcaseMeta struct {
	Index      int    `json:"index"`
	InputFile  string `json:"inputFile"`
	OutputFile string `json:"outputFile"`
	Hidden     bool   `json:"hidden"`
}

// CheckerMeta describes the checker configuration.
type CheckerMeta struct {
	Type string `json:"type"` // "standard" | "strict" | "spj"
}

// SPJMeta describes the special judge configuration.
type SPJMeta struct {
	Language   string `json:"language"`
	SourceFile string `json:"sourceFile"`
}

// Checker type constants.
const (
	CheckerStandard = "standard"
	CheckerStrict   = "strict"
	CheckerSPJ      = "spj"
)

// UploadResponse is the response for POST /api/testcase/upload.
type UploadResponse struct {
	TcID          string `json:"tcId"`
	FileCount     int    `json:"fileCount"`
	TotalSize     int64  `json:"totalSize"`
	TestcaseCount int    `json:"testcaseCount"`
}

// DeleteResponse is the response for DELETE /api/testcase/:tcId.
type DeleteResponse struct {
	TcID    string `json:"tcId"`
	Deleted bool   `json:"deleted"`
}

// HealthResponse is the response for GET /api/health.
type HealthResponse struct {
	Status      string `json:"status"`
	Version     string `json:"version"`
	Uptime      int64  `json:"uptime"`
	Concurrency int    `json:"concurrency"`
	Running     int    `json:"running"`
	Queued      int    `json:"queued"`
}
