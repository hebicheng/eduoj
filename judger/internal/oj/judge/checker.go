package judge

import (
	"bytes"
	"fmt"
	"strings"

	"github.com/criyle/go-judge/internal/oj/model"
)

// Checker compares user output against expected output.
type Checker interface {
	Compare(stdout, expected []byte) (verdict string, detail string)
}

// NewChecker creates a checker based on type.
func NewChecker(checkerType string) Checker {
	switch checkerType {
	case model.CheckerStrict:
		return &StrictChecker{}
	case model.CheckerSPJ:
		return &SPJChecker{}
	default:
		return &StandardChecker{}
	}
}

// StandardChecker trims trailing whitespace from each line before comparison.
type StandardChecker struct{}

func (c *StandardChecker) Compare(stdout, expected []byte) (string, string) {
	stdoutLines := normalizeLines(stdout)
	expectedLines := normalizeLines(expected)

	if len(stdoutLines) != len(expectedLines) {
		return model.VerdictWA, fmt.Sprintf("line count differs: got %d, expected %d",
			len(stdoutLines), len(expectedLines))
	}

	hasPE := false
	for i := range stdoutLines {
		got := strings.TrimRight(stdoutLines[i], " \t\r")
		want := strings.TrimRight(expectedLines[i], " \t\r")
		if got != want {
			if strings.TrimSpace(got) == strings.TrimSpace(want) {
				hasPE = true
				continue
			}
			return model.VerdictWA, fmt.Sprintf("line %d differs:\n  got: %q\n  want: %q",
				i+1, truncateLine(got, 200), truncateLine(want, 200))
		}
	}

	if hasPE {
		return model.VerdictPE, "presentation error: whitespace differences"
	}
	return model.VerdictAC, ""
}

// StrictChecker does byte-level comparison.
type StrictChecker struct{}

func (c *StrictChecker) Compare(stdout, expected []byte) (string, string) {
	if bytes.Equal(stdout, expected) {
		return model.VerdictAC, ""
	}
	return model.VerdictWA, fmt.Sprintf("output differs:\n  got: %q\n  want: %q",
		truncateLine(string(stdout), 200), truncateLine(string(expected), 200))
}

// SPJChecker runs a special judge program to determine the verdict.
// The actual execution is handled by the judge runner, so this checker
// stores the SPJ metadata and lets the runner handle execution.
type SPJChecker struct{}

func (c *SPJChecker) Compare(stdout, expected []byte) (string, string) {
	// SPJ comparison is handled externally by the judge runner.
	// This method should not be called directly for SPJ.
	return model.VerdictSE, "SPJ checker must be invoked via runner"
}

// normalizeLines splits by newline, trims trailing whitespace, and removes trailing empty lines.
func normalizeLines(data []byte) []string {
	lines := strings.Split(string(data), "\n")
	// Remove trailing empty lines
	for len(lines) > 0 && strings.TrimSpace(lines[len(lines)-1]) == "" {
		lines = lines[:len(lines)-1]
	}
	return lines
}

func truncateLine(s string, maxLen int) string {
	if len(s) > maxLen {
		return s[:maxLen] + "..."
	}
	return s
}
