package compiler

import (
	"fmt"
	"strings"

	"github.com/google/shlex"
)

// LanguageDef defines how to compile and run a language.
type LanguageDef struct {
	Key               string  `json:"key"`
	DisplayName       string  `json:"displayName"`
	FileExtension     string  `json:"fileExtension"`
	CompileCommand    string  `json:"compileCommand"` // empty = no compile needed
	RunCommand        string  `json:"runCommand"`
	CompileCPULimitMs int     `json:"compileCPULimitMs"` // 0 = not applicable
	CompileMemoryMb   int     `json:"compileMemoryMb"`   // 0 = not applicable
	CompileProcLimit  int     `json:"compileProcLimit"`
	TimeMultiplier    float64 `json:"timeMultiplier"`
	MemoryExtraMb     int     `json:"memoryExtraMb"`
}

// Placeholders for command templates.
const (
	PlaceholderSrc    = "{src}"
	PlaceholderExe    = "{exe}"
	PlaceholderMemory = "{memory}"
)

// Builtin languages.
var builtinLanguages = map[string]LanguageDef{
	"c": {
		Key:               "c",
		DisplayName:       "C",
		FileExtension:     ".c",
		CompileCommand:    "gcc -O2 -std=c11 {src} -o {exe} -lm",
		RunCommand:        "./{exe}",
		CompileCPULimitMs: 10000,
		CompileMemoryMb:   256,
		CompileProcLimit:  20,
		TimeMultiplier:    1.0,
		MemoryExtraMb:     0,
	},
	"cpp17": {
		Key:               "cpp17",
		DisplayName:       "C++17",
		FileExtension:     ".cpp",
		CompileCommand:    "g++ -O2 -std=c++17 {src} -o {exe}",
		RunCommand:        "./{exe}",
		CompileCPULimitMs: 30000,
		CompileMemoryMb:   512,
		CompileProcLimit:  20,
		TimeMultiplier:    1.0,
		MemoryExtraMb:     0,
	},
	"java17": {
		Key:               "java17",
		DisplayName:       "Java 17",
		FileExtension:     ".java",
		CompileCommand:    `/bin/sh -c "mkdir -p classes && javac -d classes {src} && tar -cf {exe} classes"`,
		RunCommand:        `/bin/sh -c "tar -xf {exe} && exec java -cp classes -Xmx{memory}m Main"`,
		CompileCPULimitMs: 15000,
		CompileMemoryMb:   512,
		CompileProcLimit:  50,
		TimeMultiplier:    2.0,
		MemoryExtraMb:     256,
	},
	"python3": {
		Key:               "python3",
		DisplayName:       "Python 3",
		FileExtension:     ".py",
		CompileCommand:    "", // no compile
		RunCommand:        "python3 {src}",
		CompileCPULimitMs: 0,
		CompileMemoryMb:   0,
		CompileProcLimit:  0,
		TimeMultiplier:    3.0,
		MemoryExtraMb:     64,
	},
	"go": {
		Key:               "go",
		DisplayName:       "Go",
		FileExtension:     ".go",
		CompileCommand:    "go build -o {exe} {src}",
		RunCommand:        "./{exe}",
		CompileCPULimitMs: 30000,
		CompileMemoryMb:   768,
		CompileProcLimit:  50,
		TimeMultiplier:    1.0,
		MemoryExtraMb:     128,
	},
}

// Registry manages available languages.
type Registry struct {
	languages map[string]LanguageDef
}

// NewRegistry creates a new language registry with builtin languages.
func NewRegistry() *Registry {
	return &Registry{
		languages: builtinLanguages,
	}
}

// Get returns the language definition for a key.
func (r *Registry) Get(key string) (LanguageDef, error) {
	lang, ok := r.languages[key]
	if !ok {
		return LanguageDef{}, fmt.Errorf("unknown language: %q", key)
	}
	return lang, nil
}

// Exists checks if a language key is registered.
func (r *Registry) Exists(key string) bool {
	_, ok := r.languages[key]
	return ok
}

// BuildCompileCommand replaces placeholders in the compile command.
func (l LanguageDef) BuildCompileCommand(srcPath, exePath string) []string {
	if l.CompileCommand == "" {
		return nil
	}
	cmd := l.CompileCommand
	cmd = strings.ReplaceAll(cmd, PlaceholderSrc, srcPath)
	cmd = strings.ReplaceAll(cmd, PlaceholderExe, exePath)
	args, err := shlex.Split(cmd)
	if err != nil {
		return strings.Fields(cmd)
	}
	return args
}

// BuildRunCommand replaces placeholders in the run command.
func (l LanguageDef) BuildRunCommand(srcPath, exePath string, memoryMb int) []string {
	cmd := l.RunCommand
	cmd = strings.ReplaceAll(cmd, PlaceholderSrc, srcPath)
	cmd = strings.ReplaceAll(cmd, PlaceholderExe, exePath)
	cmd = strings.ReplaceAll(cmd, PlaceholderMemory, fmt.Sprintf("%d", memoryMb))
	args, err := shlex.Split(cmd)
	if err != nil {
		return strings.Fields(cmd)
	}
	return args
}

// NeedsCompile returns true if the language requires compilation.
func (l LanguageDef) NeedsCompile() bool {
	return l.CompileCommand != ""
}

// SourceFileName returns the source file name for a submission.
func (l LanguageDef) SourceFileName(submissionID string) string {
	if l.Key == "java17" {
		return "Main.java"
	}
	return submissionID + l.FileExtension
}

// ExeFileName returns the executable file name for a submission.
func (l LanguageDef) ExeFileName(submissionID string) string {
	if l.Key == "java17" {
		return "classes.tar"
	}
	return submissionID
}
