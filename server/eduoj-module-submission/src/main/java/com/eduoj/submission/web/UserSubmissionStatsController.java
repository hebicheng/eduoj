package com.eduoj.submission.web;

import com.eduoj.common.api.ApiResponse;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.submission.dto.UserRecommendedProblemView;
import com.eduoj.submission.dto.UserRecentProblemView;
import com.eduoj.submission.dto.UserSubmissionActivityView;
import com.eduoj.submission.service.SubmissionService;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequiredArgsConstructor
public class UserSubmissionStatsController {

    private final SubmissionService submissionService;

    @GetMapping("/api/users/me/recent-problems")
    public ApiResponse<List<UserRecentProblemView>> recentProblems(@AuthenticationPrincipal AuthPrincipal me,
                                                                   @RequestParam(name = "limit", defaultValue = "5") int limit) {
        if (me == null) throw new ApiException(ErrorCode.UNAUTHORIZED, "需要登录");
        return ApiResponse.ok(submissionService.recentProblems(me.userId(), limit));
    }

    @GetMapping("/api/users/me/recommended-problems")
    public ApiResponse<List<UserRecommendedProblemView>> recommendedProblems(@AuthenticationPrincipal AuthPrincipal me,
                                                                             @RequestParam(name = "limit", defaultValue = "4") int limit) {
        if (me == null) throw new ApiException(ErrorCode.UNAUTHORIZED, "需要登录");
        return ApiResponse.ok(submissionService.recommendedProblems(me.userId(), limit));
    }

    @GetMapping("/api/users/me/submission-activity")
    public ApiResponse<List<UserSubmissionActivityView>> submissionActivity(@AuthenticationPrincipal AuthPrincipal me,
                                                                            @RequestParam(name = "days", defaultValue = "7") int days) {
        if (me == null) throw new ApiException(ErrorCode.UNAUTHORIZED, "需要登录");
        return ApiResponse.ok(submissionService.submissionActivity(me.userId(), days));
    }
}
