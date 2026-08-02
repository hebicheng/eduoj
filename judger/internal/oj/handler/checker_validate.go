package handler

import (
	"fmt"

	"github.com/criyle/go-judge/internal/oj/compiler"
	"github.com/criyle/go-judge/internal/oj/model"
)

// validateCheckerParams 校验 checker / spj 参数的一致性。
// 当 checker == "spj" 时，spjLanguage 和 spjSource 必填，且 spjLanguage 必须在注册表中。
// 当 checker 为空或非 spj 时，忽略 spj 参数。
// 返回值：ok=true 表示通过；ok=false 时 msg 为错误信息。
func validateCheckerParams(checker, spjLanguage, spjSource string, registry *compiler.Registry) (ok bool, msg string) {
	if checker == "" || checker == model.CheckerStandard || checker == model.CheckerStrict {
		return true, ""
	}
	if checker != model.CheckerSPJ {
		return false, fmt.Sprintf("checker must be standard, strict, or spj, got %q", checker)
	}
	// checker == spj
	if spjLanguage == "" {
		return false, "spjLanguage is required when checker is spj"
	}
	if spjSource == "" {
		return false, "spjSource is required when checker is spj"
	}
	if !registry.Exists(spjLanguage) {
		return false, "unknown spjLanguage: " + spjLanguage
	}
	return true, ""
}
