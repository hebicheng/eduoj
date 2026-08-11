package com.eduoj.user.web;

import com.eduoj.common.api.ApiResponse;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.user.dto.UserActivityPointView;
import com.eduoj.user.dto.UserStatsView;
import com.eduoj.user.dto.UserTopicMasteryView;
import com.eduoj.user.service.UserStatsService;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequiredArgsConstructor
public class UserStatsController {

    private final UserStatsService userStatsService;

    @GetMapping("/api/users/me/stats")
    public ApiResponse<UserStatsView> myStats(@AuthenticationPrincipal AuthPrincipal principal) {
        requireLogin(principal);
        return ApiResponse.ok(userStatsService.getMyStats(principal.userId()));
    }

    @GetMapping("/api/users/me/activity-heatmap")
    public ApiResponse<List<UserActivityPointView>> myActivityHeatmap(@AuthenticationPrincipal AuthPrincipal principal) {
        requireLogin(principal);
        return ApiResponse.ok(userStatsService.getMyActivityHeatmap(principal.userId()));
    }

    @GetMapping("/api/users/me/topic-mastery")
    public ApiResponse<List<UserTopicMasteryView>> myTopicMastery(@AuthenticationPrincipal AuthPrincipal principal) {
        requireLogin(principal);
        return ApiResponse.ok(userStatsService.getMyTopicMastery(principal.userId()));
    }

    // ── 公开版（查看他人主页，GET 白名单）──
    // 热力图/连续打卡为用户拍板认定的不敏感公开数据 → 与他人看到的完全一致（全量口径，与 /me 相同）；
    // 提交总数/AC/知识点掌握仍按公开刷题口径（不泄露课程作业/私有比赛内容）

    @GetMapping("/api/users/{id}/stats")
    public ApiResponse<UserStatsView> stats(@PathVariable("id") Long id) {
        return ApiResponse.ok(userStatsService.getStats(id, true));
    }

    @GetMapping("/api/users/{id}/activity-heatmap")
    public ApiResponse<List<UserActivityPointView>> activityHeatmap(@PathVariable("id") Long id) {
        return ApiResponse.ok(userStatsService.getMyActivityHeatmap(id));
    }

    @GetMapping("/api/users/{id}/topic-mastery")
    public ApiResponse<List<UserTopicMasteryView>> topicMastery(@PathVariable("id") Long id) {
        return ApiResponse.ok(userStatsService.getTopicMastery(id, true));
    }

    private static void requireLogin(AuthPrincipal principal) {
        if (principal == null) throw new ApiException(ErrorCode.UNAUTHORIZED, "请先登录");
    }

}
