package com.eduoj.activity.web;

import com.eduoj.activity.dto.ActivityRegistrationView;
import com.eduoj.activity.dto.ActivityView;
import com.eduoj.activity.service.ActivityService;
import com.eduoj.common.api.ApiResponse;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.common.security.Capability;
import com.eduoj.common.security.SecurityChecks;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/**
 * 活动报名用户端(登录用户可见/可报名)。
 * 注:管理端在 ActivityAdminController(独立类,/api/admin/activities),避免路由错位。
 */
@RestController
@RequiredArgsConstructor
@RequestMapping("/api/activities")
public class ActivityController {

    private final ActivityService activityService;

    /** 工作台横幅数据源(已发布+开启横幅+在报名窗内) */
    @GetMapping("/banners")
    public ApiResponse<List<com.eduoj.activity.dto.ActivityListItemView>> banners(@AuthenticationPrincipal AuthPrincipal me) {
        SecurityChecks.requireCapability(me, Capability.ACTIVITY_LIST_PUBLIC);
        return ApiResponse.ok(activityService.listBanners());
    }

    @GetMapping
    public ApiResponse<ActivityService.ActivityPageResult> list(@AuthenticationPrincipal AuthPrincipal me,
                                                                @RequestParam(required = false) String phase,
                                                                @RequestParam(required = false) String keyword,
                                                                @RequestParam(required = false) Boolean mine,
                                                                @RequestParam(required = false) Integer pageNo,
                                                                @RequestParam(required = false) Integer pageSize) {
        SecurityChecks.requireCapability(me, Capability.ACTIVITY_LIST_PUBLIC);
        return ApiResponse.ok(activityService.listUser(me == null ? null : me.userId(), phase, keyword,
                Boolean.TRUE.equals(mine), pageNo, pageSize));
    }

    @GetMapping("/{id}")
    public ApiResponse<ActivityView> get(@AuthenticationPrincipal AuthPrincipal me, @PathVariable String id) {
        SecurityChecks.requireCapability(me, Capability.ACTIVITY_LIST_PUBLIC);
        if (me == null) throw ApiException.unauthorized();
        return ApiResponse.ok(activityService.getActivity(id, me.userId()));
    }

    @PostMapping("/{id}/register")
    public ApiResponse<ActivityRegistrationView> register(@AuthenticationPrincipal AuthPrincipal me, @PathVariable String id,
                                                          @RequestBody(required = false) Map<String, Object> payload) {
        SecurityChecks.requireCapability(me, Capability.ACTIVITY_LIST_PUBLIC);
        if (me == null) throw ApiException.unauthorized();
        return ApiResponse.ok(activityService.register(me.userId(), id, payload == null ? new java.util.HashMap<>() : payload));
    }

    @DeleteMapping("/{id}/register")
    public ApiResponse<Boolean> cancel(@AuthenticationPrincipal AuthPrincipal me, @PathVariable String id) {
        SecurityChecks.requireCapability(me, Capability.ACTIVITY_LIST_PUBLIC);
        if (me == null) throw ApiException.unauthorized();
        return ApiResponse.ok(activityService.cancelRegistration(me.userId(), id));
    }
}
