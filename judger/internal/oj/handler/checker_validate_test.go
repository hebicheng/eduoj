package handler

import (
	"testing"

	"github.com/criyle/go-judge/internal/oj/compiler"
	"github.com/criyle/go-judge/internal/oj/model"
)

func TestValidateCheckerParams(t *testing.T) {
	reg := compiler.NewRegistry()

	tests := []struct {
		name        string
		checker     string
		spjLanguage string
		spjSource   string
		wantOK      bool
		wantMsgSub  string // 空表示不检查 msg 内容
	}{
		{
			name:        "empty checker defaults to ok",
			checker:     "",
			spjLanguage: "",
			spjSource:   "",
			wantOK:      true,
		},
		{
			name:        "standard ok",
			checker:     model.CheckerStandard,
			spjLanguage: "",
			spjSource:   "",
			wantOK:      true,
		},
		{
			name:        "strict ok",
			checker:     model.CheckerStrict,
			spjLanguage: "",
			spjSource:   "",
			wantOK:      true,
		},
		{
			name:        "spj with valid lang and source",
			checker:     model.CheckerSPJ,
			spjLanguage: "cpp17",
			spjSource:   "int main(){}",
			wantOK:      true,
		},
		{
			name:        "spj missing language",
			checker:     model.CheckerSPJ,
			spjLanguage: "",
			spjSource:   "int main(){}",
			wantOK:      false,
			wantMsgSub:  "spjLanguage is required",
		},
		{
			name:        "spj missing source",
			checker:     model.CheckerSPJ,
			spjLanguage: "cpp17",
			spjSource:   "",
			wantOK:      false,
			wantMsgSub:  "spjSource is required",
		},
		{
			name:        "spj missing both",
			checker:     model.CheckerSPJ,
			spjLanguage: "",
			spjSource:   "",
			wantOK:      false,
			wantMsgSub:  "spjLanguage is required",
		},
		{
			name:        "spj with unknown language",
			checker:     model.CheckerSPJ,
			spjLanguage: "rust",
			spjSource:   "fn main(){}",
			wantOK:      false,
			wantMsgSub:  "unknown spjLanguage",
		},
		{
			name:        "unknown checker rejected",
			checker:     "fuzzy",
			spjLanguage: "",
			spjSource:   "",
			wantOK:      false,
			wantMsgSub:  "checker must be standard, strict, or spj",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			ok, msg := validateCheckerParams(tt.checker, tt.spjLanguage, tt.spjSource, reg)
			if ok != tt.wantOK {
				t.Fatalf("validateCheckerParams() ok = %v, want %v (msg=%q)", ok, tt.wantOK, msg)
			}
			if !tt.wantOK && tt.wantMsgSub != "" && !contains(msg, tt.wantMsgSub) {
				t.Fatalf("validateCheckerParams() msg = %q, want substring %q", msg, tt.wantMsgSub)
			}
		})
	}
}

func contains(s, sub string) bool {
	return len(sub) <= len(s) && (sub == s || (len(sub) > 0 && indexOf(s, sub) >= 0))
}

func indexOf(s, sub string) int {
	for i := 0; i+len(sub) <= len(s); i++ {
		if s[i:i+len(sub)] == sub {
			return i
		}
	}
	return -1
}
