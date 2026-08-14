package com.eduoj.problem.web;

import com.eduoj.common.api.ApiResponse;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.common.security.Capability;
import com.eduoj.problem.dto.TagPageResult;
import com.eduoj.problem.dto.TagView;
import com.eduoj.problem.service.TagService;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/**
 * 标签库接口：
 * - GET  /api/tags?keyword=         联想候选（登录即可，仅 approved）
 * - GET  /api/tags/statuses         全量标签名→状态 map（登录即可，编辑页回显用）
 * - GET  /api/tags/manage           管理分页（超管）
 * - POST /api/tags/{id}/review      审核（approve / reject，超管）
 * - DELETE /api/tags/{id}           删除（超管）
 */
@RestController
@RequestMapping("/api/tags")
@RequiredArgsConstructor
public class TagController {

    private final TagService tagService;

    @GetMapping
    public ApiResponse<List<TagView>> candidates(@RequestParam(value = "keyword", required = false) String keyword) {
        return ApiResponse.ok(tagService.candidates(keyword));
    }

    /** 全量标签名→状态（登录即可；TagInput 回显区分 pending/rejected） */
    @GetMapping("/statuses")
    public ApiResponse<Map<String, String>> statuses(@AuthenticationPrincipal AuthPrincipal me) {
        return ApiResponse.ok(tagService.statuses());
    }

    @GetMapping("/manage")
    public ApiResponse<TagPageResult> manage(@AuthenticationPrincipal AuthPrincipal me,
                                             @RequestParam(value = "status", required = false) String status,
                                             @RequestParam(value = "keyword", required = false) String keyword,
                                             @RequestParam(value = "pageNo", required = false) Long pageNo,
                                             @RequestParam(value = "pageSize", required = false) Long pageSize) {
        requireManage(me);
        return ApiResponse.ok(tagService.manageList(status, pageNo, pageSize, keyword));
    }

    /** 超管新增标签（直接 approved，立即生效） */
    @PostMapping
    public ApiResponse<TagView> create(@AuthenticationPrincipal AuthPrincipal me,
                                       @RequestBody(required = false) Map<String, Object> body) {
        requireManage(me);
        String name = body == null ? null : String.valueOf(body.getOrDefault("name", ""));
        return ApiResponse.ok(tagService.create(me.userId(), name));
    }

    /** 超管重命名标签 */
    @PatchMapping("/{id}")
    public ApiResponse<TagView> rename(@AuthenticationPrincipal AuthPrincipal me,
                                       @PathVariable("id") Long id,
                                       @RequestBody(required = false) Map<String, Object> body) {
        requireManage(me);
        String name = body == null ? null : String.valueOf(body.getOrDefault("name", ""));
        return ApiResponse.ok(tagService.rename(id, name));
    }

    @PostMapping("/{id}/review")
    public ApiResponse<TagView> review(@AuthenticationPrincipal AuthPrincipal me,
                                       @PathVariable("id") Long id,
                                       @RequestBody(required = false) Map<String, Object> body) {
        requireManage(me);
        boolean approved = body == null || !body.containsKey("approved")
                || Boolean.parseBoolean(String.valueOf(body.get("approved")));
        return ApiResponse.ok(tagService.review(id, approved, me.userId()));
    }

    @DeleteMapping("/{id}")
    public ApiResponse<Boolean> delete(@AuthenticationPrincipal AuthPrincipal me,
                                       @PathVariable("id") Long id) {
        requireManage(me);
        tagService.delete(id);
        return ApiResponse.ok(true);
    }

    private void requireManage(AuthPrincipal me) {
        if (me == null || !me.can(Capability.PROBLEM_MANAGE_ALL)) {
            throw new ApiException(ErrorCode.FORBIDDEN, "只有超级管理员可以管理标签");
        }
    }
}
