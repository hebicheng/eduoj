package com.eduoj.app.search;

import com.eduoj.common.api.ApiResponse;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.common.security.Capability;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/** 全局搜索（docs/20 P1）：分组实时联想，登录/匿名均可搜公开内容 */
@RestController
@RequiredArgsConstructor
public class SearchController {

    private final SearchService searchService;

    @GetMapping("/api/search")
    public ApiResponse<Map<String, Object>> search(@AuthenticationPrincipal AuthPrincipal me,
                                                   @RequestParam String q,
                                                   @RequestParam(defaultValue = "5") int limit) {
        if (q == null || q.isBlank()) return ApiResponse.ok(Map.of());
        Long userId = me == null ? null : me.userId();
        boolean canManageAll = me != null && me.can(Capability.PROBLEM_MANAGE_ALL);
        int capped = Math.min(Math.max(1, limit), 10);
        return ApiResponse.ok(searchService.search(userId, canManageAll, q.trim(), capped));
    }
}
