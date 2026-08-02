package com.eduoj.user.web;

import com.eduoj.common.api.ApiResponse;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.user.dto.UserActivityPointView;
import com.eduoj.user.dto.UserStatsView;
import com.eduoj.user.dto.UserTopicMasteryView;
import com.eduoj.user.service.UserStatsService;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequiredArgsConstructor
public class UserStatsController {

    private final UserStatsService userStatsService;

    @GetMapping("/api/users/me/stats")
    public ApiResponse<UserStatsView> myStats(@AuthenticationPrincipal AuthPrincipal principal) {
        return ApiResponse.ok(userStatsService.getMyStats(principal.userId()));
    }

    @GetMapping("/api/users/me/activity-heatmap")
    public ApiResponse<List<UserActivityPointView>> myActivityHeatmap(@AuthenticationPrincipal AuthPrincipal principal) {
        return ApiResponse.ok(userStatsService.getMyActivityHeatmap(principal.userId()));
    }

    @GetMapping("/api/users/me/topic-mastery")
    public ApiResponse<List<UserTopicMasteryView>> myTopicMastery(@AuthenticationPrincipal AuthPrincipal principal) {
        return ApiResponse.ok(userStatsService.getMyTopicMastery(principal.userId()));
    }

}
