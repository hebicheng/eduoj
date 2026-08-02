package testcase

import (
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"os"
	"path/filepath"
	"regexp"

	"github.com/criyle/go-judge/internal/oj/model"
)

var safeIDPattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$`)

// Manager handles testcase file operations.
type Manager struct {
	testcaseDir string
}

// NewManager creates a new testcase manager.
func NewManager(testcaseDir string) *Manager {
	return &Manager{testcaseDir: testcaseDir}
}

// DataDir returns the root testcase directory.
func (m *Manager) TestcaseDir() string {
	return m.testcaseDir
}

// TcDir returns the directory for a specific tcId.
func (m *Manager) TcDir(tcID string) string {
	return filepath.Join(m.testcaseDir, tcID)
}

func ValidateID(kind, id string) error {
	if !safeIDPattern.MatchString(id) {
		return fmt.Errorf("%s must match [A-Za-z0-9][A-Za-z0-9._-]{0,127}", kind)
	}
	return nil
}

func ValidateDataFilename(name string) error {
	if name == "" || filepath.Base(name) != name || filepath.Clean(name) != name || filepath.IsAbs(name) {
		return fmt.Errorf("invalid file name %q", name)
	}
	return nil
}

// Exists checks if testcase exists for a tcId.
func (m *Manager) Exists(tcID string) bool {
	if ValidateID("tcId", tcID) != nil {
		return false
	}
	info, err := os.Stat(m.TcDir(tcID))
	if err != nil {
		return false
	}
	return info.IsDir()
}

// SaveUpload saves multipart upload to the testcase directory.
// Returns the parsed mate.json and list of saved files.
func (m *Manager) SaveUpload(tcID string, mateFile *multipart.FileHeader, files map[string]*multipart.FileHeader) (*model.MateJson, *model.UploadResponse, error) {
	if err := ValidateID("tcId", tcID); err != nil {
		return nil, nil, err
	}

	for name := range files {
		if err := ValidateDataFilename(name); err != nil {
			return nil, nil, err
		}
	}

	// Parse mate.json first
	mate, err := parseMateJSON(mateFile)
	if err != nil {
		return nil, nil, fmt.Errorf("parse mate.json: %w", err)
	}
	if err := validateMate(mate); err != nil {
		return nil, nil, err
	}

	tmpDir, err := os.MkdirTemp(m.testcaseDir, "."+tcID+"-upload-*")
	if err != nil {
		return nil, nil, fmt.Errorf("create temp testcase directory: %w", err)
	}
	defer os.RemoveAll(tmpDir)

	// Save all files
	var totalSize int64
	saved := make(map[string]bool)
	for name, fh := range files {
		if err := saveFile(tmpDir, name, fh); err != nil {
			return nil, nil, fmt.Errorf("save file %s: %w", name, err)
		}
		totalSize += fh.Size
		saved[name] = true
	}

	// Validate that all referenced test case files exist
	for _, tc := range mate.Testcases {
		if !saved[tc.InputFile] {
			return nil, nil, fmt.Errorf("test case %d input file %q not found in upload", tc.Index, tc.InputFile)
		}
		if !saved[tc.OutputFile] {
			return nil, nil, fmt.Errorf("test case %d output file %q not found in upload", tc.Index, tc.OutputFile)
		}
	}

	tcDir := m.TcDir(tcID)
	backupDir := tcDir + ".bak"
	hadBackup := false
	os.RemoveAll(backupDir)
	if m.Exists(tcID) {
		if err := os.Rename(tcDir, backupDir); err != nil {
			return nil, nil, fmt.Errorf("backup existing testcase: %w", err)
		}
		hadBackup = true
	}
	if err := os.Rename(tmpDir, tcDir); err != nil {
		if hadBackup {
			os.Rename(backupDir, tcDir)
		}
		return nil, nil, fmt.Errorf("activate testcase: %w", err)
	}
	if hadBackup {
		os.RemoveAll(backupDir)
	}

	return mate, &model.UploadResponse{
		TcID:          tcID,
		FileCount:     len(files),
		TotalSize:     totalSize,
		TestcaseCount: len(mate.Testcases),
	}, nil
}

// LoadMate reads and parses mate.json for a tcId.
func (m *Manager) LoadMate(tcID string) (*model.MateJson, error) {
	if err := ValidateID("tcId", tcID); err != nil {
		return nil, err
	}
	matePath := filepath.Join(m.TcDir(tcID), "mate.json")
	data, err := os.ReadFile(matePath)
	if err != nil {
		return nil, fmt.Errorf("read mate.json: %w", err)
	}
	var mate model.MateJson
	if err := json.Unmarshal(data, &mate); err != nil {
		return nil, fmt.Errorf("parse mate.json: %w", err)
	}
	if err := validateMate(&mate); err != nil {
		return nil, err
	}
	return &mate, nil
}

// ReadFile reads a testcase file for a tcId.
func (m *Manager) ReadFile(tcID, filename string) ([]byte, error) {
	if err := ValidateID("tcId", tcID); err != nil {
		return nil, err
	}
	if err := ValidateDataFilename(filename); err != nil {
		return nil, err
	}
	path := filepath.Join(m.TcDir(tcID), filename)
	return os.ReadFile(path)
}

// FilePath returns the absolute path to a testcase file.
func (m *Manager) FilePath(tcID, filename string) string {
	if ValidateID("tcId", tcID) != nil || ValidateDataFilename(filename) != nil {
		return ""
	}
	return filepath.Join(m.TcDir(tcID), filename)
}

// Delete removes all testcase for a tcId.
func (m *Manager) Delete(tcID string) error {
	if err := ValidateID("tcId", tcID); err != nil {
		return err
	}
	tcDir := m.TcDir(tcID)
	if !m.Exists(tcID) {
		return fmt.Errorf("testcase not found: %s", tcID)
	}
	return os.RemoveAll(tcDir)
}

func parseMateJSON(fh *multipart.FileHeader) (*model.MateJson, error) {
	// fh was identified as the mate.json form field by the handler;
	// don't gate on the uploaded filename — it may differ from "mate.json"
	f, err := fh.Open()
	if err != nil {
		return nil, err
	}
	defer f.Close()

	data, err := io.ReadAll(f)
	if err != nil {
		return nil, err
	}

	var mate model.MateJson
	if err := json.Unmarshal(data, &mate); err != nil {
		return nil, fmt.Errorf("invalid JSON: %w", err)
	}
	if mate.Version != 1 {
		return nil, fmt.Errorf("unsupported mate.json version: %d", mate.Version)
	}
	if len(mate.Testcases) == 0 {
		return nil, fmt.Errorf("mate.json has no test cases")
	}
	// checker.type 不再必填——实际 checker 由接口请求体传入。
	// mate.json 中的 checker 节点仅为信息保留（向后兼容）。
	return &mate, nil
}

func validateMate(mate *model.MateJson) error {
	if mate.Version != 1 {
		return fmt.Errorf("unsupported mate.json version: %d", mate.Version)
	}
	if len(mate.Testcases) == 0 {
		return fmt.Errorf("mate.json has no test cases")
	}
	// checker.type is informational only; the runner gets the actual checker
	// config (type, language, source) from the request body, not from mate.json.
	switch mate.Checker.Type {
	case "", model.CheckerStandard, model.CheckerStrict, model.CheckerSPJ:
	default:
		return fmt.Errorf("unknown checker.type: %s", mate.Checker.Type)
	}
	for _, tc := range mate.Testcases {
		if tc.Index <= 0 {
			return fmt.Errorf("test case index must be positive")
		}
		if err := ValidateDataFilename(tc.InputFile); err != nil {
			return fmt.Errorf("test case %d inputFile: %w", tc.Index, err)
		}
		if err := ValidateDataFilename(tc.OutputFile); err != nil {
			return fmt.Errorf("test case %d outputFile: %w", tc.Index, err)
		}
	}
	return nil
}

func saveFile(tcDir, filename string, fh *multipart.FileHeader) error {
	f, err := fh.Open()
	if err != nil {
		return err
	}
	defer f.Close()

	dst, err := os.Create(filepath.Join(tcDir, filename))
	if err != nil {
		return err
	}
	defer dst.Close()

	_, err = io.Copy(dst, f)
	return err
}
