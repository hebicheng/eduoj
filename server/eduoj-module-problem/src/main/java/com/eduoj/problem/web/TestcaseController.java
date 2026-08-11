package com.eduoj.problem.web;

import com.eduoj.common.api.ApiResponse;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.common.security.Capability;
import com.eduoj.problem.dto.TestcaseView;
import com.eduoj.problem.service.TestcaseService;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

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

    /** 更新测试点配置（isSample/score/checker）。payload: { entries: [{index, isSample, score}], checker }. */
    @PatchMapping("/{id}")
    public ApiResponse<TestcaseView> updateConfig(@AuthenticationPrincipal AuthPrincipal me,
                                                   @PathVariable("id") String id,
                                                   @RequestBody Map<String, Object> config) {
        return ApiResponse.ok(testcaseService.updateConfig(me.userId(), me.can(Capability.PROBLEM_MANAGE_ALL), id, config));
    }
}
