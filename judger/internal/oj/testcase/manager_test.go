package testcase

import (
	"bytes"
	"mime/multipart"
	"os"
	"path/filepath"
	"testing"
)

func makeFileHeader(t *testing.T, fieldName, filename, content string) *multipart.FileHeader {
	t.Helper()
	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)
	fw, err := w.CreateFormFile(fieldName, filename)
	if err != nil {
		t.Fatalf("CreateFormFile: %v", err)
	}
	if _, err := fw.Write([]byte(content)); err != nil {
		t.Fatalf("write multipart file: %v", err)
	}
	if err := w.Close(); err != nil {
		t.Fatalf("close multipart writer: %v", err)
	}
	r := multipart.NewReader(&buf, w.Boundary())
	form, err := r.ReadForm(1 << 20)
	if err != nil {
		t.Fatalf("ReadForm: %v", err)
	}
	t.Cleanup(func() { _ = form.RemoveAll() })
	return form.File[fieldName][0]
}

func TestSaveUploadUsesFormFieldNames(t *testing.T) {
	m := NewManager(t.TempDir())
	mate := makeFileHeader(t, "mate.json", "random-name.json", `{"version":1,"testcases":[{"index":1,"inputFile":"1.in","outputFile":"1.out"}],"checker":{"type":"standard"}}`)
	files := map[string]*multipart.FileHeader{
		"mate.json": mate,
		"1.in":      makeFileHeader(t, "file", "local-input.tmp", "1 2"),
		"1.out":     makeFileHeader(t, "file", "local-output.tmp", "3"),
	}

	_, resp, err := m.SaveUpload("tc-ok-1", mate, files)
	if err != nil {
		t.Fatalf("SaveUpload: %v", err)
	}
	if resp.FileCount != 3 {
		t.Fatalf("FileCount = %d, want 3", resp.FileCount)
	}
	if _, err := os.Stat(filepath.Join(m.TcDir("tc-ok-1"), "1.in")); err != nil {
		t.Fatalf("stored input by field name: %v", err)
	}
	if _, err := os.Stat(filepath.Join(m.TcDir("tc-ok-1"), "local-input.tmp")); !os.IsNotExist(err) {
		t.Fatalf("stored using client filename, stat err=%v", err)
	}
}

func TestSaveUploadDoesNotReplaceExistingDataOnInvalidUpload(t *testing.T) {
	m := NewManager(t.TempDir())
	goodMate := makeFileHeader(t, "mate.json", "mate.json", `{"version":1,"testcases":[{"index":1,"inputFile":"1.in","outputFile":"1.out"}],"checker":{"type":"standard"}}`)
	goodFiles := map[string]*multipart.FileHeader{
		"mate.json": goodMate,
		"1.in":      makeFileHeader(t, "file", "1.in", "1 2"),
		"1.out":     makeFileHeader(t, "file", "1.out", "3"),
	}
	if _, _, err := m.SaveUpload("tc-stable", goodMate, goodFiles); err != nil {
		t.Fatalf("initial SaveUpload: %v", err)
	}

	badMate := makeFileHeader(t, "mate.json", "mate.json", `{"version":1,"testcases":[{"index":1,"inputFile":"missing.in","outputFile":"1.out"}],"checker":{"type":"standard"}}`)
	badFiles := map[string]*multipart.FileHeader{
		"mate.json": badMate,
		"1.out":     makeFileHeader(t, "file", "1.out", "3"),
	}
	if _, _, err := m.SaveUpload("tc-stable", badMate, badFiles); err == nil {
		t.Fatal("SaveUpload succeeded for invalid replacement")
	}

	data, err := os.ReadFile(filepath.Join(m.TcDir("tc-stable"), "1.in"))
	if err != nil {
		t.Fatalf("old input missing after failed replacement: %v", err)
	}
	if string(data) != "1 2" {
		t.Fatalf("old input changed to %q", string(data))
	}
}

// TestSaveUploadSPJWithoutSourceFileInMate 验证：checker.type=spj 但 mate.json
// 中没有 spj 节点、上传包中也没有 SPJ 源文件时，SaveUpload 不再报错。
// SPJ 源码由后端通过 /api/judge 接口直接传入，不再从 mate.json / 上传包中读取。
func TestSaveUploadSPJWithoutSourceFileInMate(t *testing.T) {
	m := NewManager(t.TempDir())
	mateContent := `{"version":1,"testcases":[{"index":1,"inputFile":"1.in","outputFile":"1.out"}],"checker":{"type":"spj"}}`
	mate := makeFileHeader(t, "mate.json", "mate.json", mateContent)
	files := map[string]*multipart.FileHeader{
		"mate.json": mate,
		"1.in":      makeFileHeader(t, "file", "1.in", "1 2"),
		"1.out":     makeFileHeader(t, "file", "1.out", "3"),
	}

	_, resp, err := m.SaveUpload("tc-spj-new", mate, files)
	if err != nil {
		t.Fatalf("SaveUpload should accept spj without source file: %v", err)
	}
	if resp.TestcaseCount != 1 {
		t.Fatalf("TestcaseCount = %d, want 1", resp.TestcaseCount)
	}
}

// TestValidateMateAllowsEmptyCheckerType 验证：mate.json 不含 checker.type
// 时校验也能通过（向后兼容：checker 由接口传入，mate.json 仅作信息保留）。
func TestValidateMateAllowsEmptyCheckerType(t *testing.T) {
	m := NewManager(t.TempDir())
	mateContent := `{"version":1,"testcases":[{"index":1,"inputFile":"1.in","outputFile":"1.out"}]}`
	mate := makeFileHeader(t, "mate.json", "mate.json", mateContent)
	files := map[string]*multipart.FileHeader{
		"mate.json": mate,
		"1.in":      makeFileHeader(t, "file", "1.in", "1 2"),
		"1.out":     makeFileHeader(t, "file", "1.out", "3"),
	}

	_, _, err := m.SaveUpload("tc-no-checker", mate, files)
	if err != nil {
		t.Fatalf("SaveUpload should accept mate without checker.type: %v", err)
	}
}

func TestValidationRejectsTraversal(t *testing.T) {
	if err := ValidateID("tcId", "../x"); err == nil {
		t.Fatal("ValidateID accepted traversal")
	}
	if err := ValidateDataFilename("../1.in"); err == nil {
		t.Fatal("ValidateDataFilename accepted traversal")
	}
}
