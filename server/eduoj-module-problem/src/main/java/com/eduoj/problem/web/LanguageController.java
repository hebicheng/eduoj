package com.eduoj.problem.web;

import com.eduoj.common.api.ApiResponse;
import com.eduoj.judge.lang.LanguageCatalog;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * 语言目录接口：
 * - GET /api/languages  全量支持语言（匿名可访问）
 * <p>
 * 前端下拉列表、Monaco 语法高亮、代码文件名后缀全部以此为准，
 * 不再在前端硬编码语言表；题目级可用语言仍由题目 allowedLanguages 决定。
 */
@RestController
@RequestMapping("/api/languages")
public class LanguageController {

    @GetMapping
    public ApiResponse<List<LanguageCatalog.Language>> list() {
        return ApiResponse.ok(LanguageCatalog.all());
    }
}
