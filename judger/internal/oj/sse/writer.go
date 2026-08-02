package sse

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"

	"github.com/criyle/go-judge/internal/oj/model"
)

// Writer wraps an http.ResponseWriter for SSE streaming.
type Writer struct {
	w       io.Writer
	flusher http.Flusher
}

// NewWriter creates a new SSE writer.
func NewWriter(w http.ResponseWriter) (*Writer, error) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		return nil, fmt.Errorf("response writer does not support flushing")
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no") // disable nginx buffering
	return &Writer{w: w, flusher: flusher}, nil
}

// WriteEvent writes an SSE event with the given event name and JSON data.
func (s *Writer) WriteEvent(event string, data any) error {
	jsonData, err := json.Marshal(data)
	if err != nil {
		return fmt.Errorf("marshal sse data: %w", err)
	}
	_, err = fmt.Fprintf(s.w, "event: %s\ndata: %s\n\n", event, string(jsonData))
	if err != nil {
		return fmt.Errorf("write sse event: %w", err)
	}
	s.flusher.Flush()
	return nil
}

// WriteStatus sends an event:status SSE event.
func (s *Writer) WriteStatus(judgeStatus string, done, total int) error {
	return s.WriteEvent("status", model.StatusEvent{
		JudgeStatus: judgeStatus,
		Done:        done,
		Total:       total,
	})
}

// WriteTestcase sends an event:testcase SSE event.
func (s *Writer) WriteTestcase(tc model.TestcaseResult) error {
	return s.WriteEvent("testcase", tc)
}

// WriteFinal sends an event:final SSE event.
func (s *Writer) WriteFinal(summary model.FinalSummary) error {
	return s.WriteEvent("final", summary)
}
