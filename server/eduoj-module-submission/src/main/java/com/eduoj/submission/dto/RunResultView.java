package com.eduoj.submission.dto;

import java.util.List;
import java.util.Map;

/** 控制台运行结果，不入提交记录。 */
public record RunResultView(
        String runId,
        String problemId,
        String language,
        String verdict,
        Integer timeMs,
        Integer memoryKb,
        String compileOutput,
        Boolean compileError,
        String error,
        List<Map<String, Object>> testcaseResults
) {
}
