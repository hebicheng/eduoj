package com.eduoj.problem.web;

import com.eduoj.common.api.ApiResponse;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.common.security.Capability;
import com.eduoj.problem.dto.TestcaseView;
import com.eduoj.problem.entity.TestcaseEntity;
import com.eduoj.problem.service.TestcaseService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;
import java.util.Map;

/**
 * 测试数据（testcase 包）接口（01 §6，V4）。
 * <p>
 * 两步走：
 *   1. POST /api/testcases 上传 ZIP → 返回 id；
 *   2. PATCH /api/problems/{id} 用 { testcaseId } 把它绑到题目上。
 */
@RestController
@RequestMapping("/api/testcases")
@RequiredArgsConstructor
public class TestcaseController {

    private final TestcaseService testcaseService;

    /** 上传测试数据 ZIP。前端 form field 名: file。 */
    @PostMapping
    public ApiResponse<TestcaseView> upload(@AuthenticationPrincipal AuthPrincipal me,
                                            @RequestParam("file") MultipartFile file) {
        // 需具备 own 域或全域出题权限（教师/管理员/超管都可以）
        if (!me.can(Capability.PROBLEM_TESTCASE_MANAGE_OWN) && !me.can(Capability.PROBLEM_MANAGE_ALL)) {
            throw com.eduoj.common.error.ApiException.forbidden("无权上传测试数据");
        }
        return ApiResponse.ok(testcaseService.upload(me.userId(), file));
    }

    /** 查看测试数据元数据。 */
    @GetMapping("/{id}")
    public ApiResponse<TestcaseView> get(@PathVariable("id") String id) {
        return ApiResponse.ok(testcaseService.get(id));
    }

    /** 删除测试数据（同时清 oj-judger + 绑定题目的引用）。 */
    @DeleteMapping("/{id}")
    public ApiResponse<Boolean> delete(@AuthenticationPrincipal AuthPrincipal me,
                                       @PathVariable("id") String id) {
        return ApiResponse.ok(testcaseService.delete(me.userId(), me.can(Capability.PROBLEM_MANAGE_ALL), id));
    }

    /** 下载测试样例包：全部 .in/.out 原文件 + mate.json。 */
    @GetMapping("/{id}/download")
    public ResponseEntity<byte[]> download(@AuthenticationPrincipal AuthPrincipal me,
                                           @PathVariable("id") String id) {
        var zip = testcaseService.downloadZip(me.userId(), me.can(Capability.PROBLEM_MANAGE_ALL), id);
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + zip.fileName() + "\"")
                .contentType(MediaType.parseMediaType("application/zip"))
                .body(zip.bytes());
    }

    /** 未使用（未绑定或绑定题目已删除）的样例列表。仅超管。 */
    @GetMapping("/unused")
    public ApiResponse<List<TestcaseEntity>> unused(@AuthenticationPrincipal AuthPrincipal me) {
        if (!me.can(Capability.PROBLEM_MANAGE_ALL)) {
            throw ApiException.forbidden("仅超管可查看未使用的测试样例");
        }
        return ApiResponse.ok(testcaseService.listUnused());
    }

    /** 批量清理未使用样例。payload: { ids: ["TC-..."] }。仅超管。 */
    @PostMapping("/cleanup")
    public ApiResponse<Map<String, Object>> cleanup(@AuthenticationPrincipal AuthPrincipal me,
                                                    @RequestBody Map<String, Object> body) {
        if (!me.can(Capability.PROBLEM_MANAGE_ALL)) {
            throw ApiException.forbidden("仅超管可清理测试样例");
        }
        List<String> ids = ((List<?>) body.getOrDefault("ids", List.of()))
                .stream().map(String::valueOf).toList();
        if (ids.isEmpty()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "未选择要清理的样例");
        return ApiResponse.ok(testcaseService.cleanup(me.userId(), true, ids));
    }

    /** 更新测试点配置（isSample/score/checker）。payload: { entries: [{index, isSample, score}], checker }. */
    @PatchMapping("/{id}")
    public ApiResponse<TestcaseView> updateConfig(@AuthenticationPrincipal AuthPrincipal me,
                                                   @PathVariable("id") String id,
                                                   @RequestBody Map<String, Object> config) {
        return ApiResponse.ok(testcaseService.updateConfig(me.userId(), me.can(Capability.PROBLEM_MANAGE_ALL), id, config));
    }
}
