package com.eduoj.activity.web;

import com.eduoj.activity.dto.ActivityRegistrationView;
import com.eduoj.activity.dto.ActivityView;
import com.eduoj.activity.service.ActivityService;
import com.eduoj.common.api.ApiResponse;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.common.security.Capability;
import com.eduoj.common.security.SecurityChecks;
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

import java.util.Map;

/**
 * 活动报名管理端(管理员仅管理自己创建的活动,超管管理全站)。
 * 独立成类挂 /api/admin/activities,避免与用户端 /api/activities 路由错位(见 docs/18 T1)。
 * 归属隔离在 Service 层 requireManage(userId, canManageAll, activity) 统一裁决。
 */
@RestController
@RequiredArgsConstructor
@RequestMapping("/api/admin/activities")
public class ActivityAdminController {

    private final ActivityService activityService;

    @GetMapping
    public ApiResponse<ActivityService.ActivityPageResult> list(@AuthenticationPrincipal AuthPrincipal me,
                                                                @RequestParam(required = false) String status,
                                                                @RequestParam(required = false) String keyword,
                                                                @RequestParam(required = false) Integer pageNo,
                                                                @RequestParam(required = false) Integer pageSize) {
        requireManage(me);
        return ApiResponse.ok(activityService.listAdmin(me.userId(), canManageAll(me), status, keyword, pageNo, pageSize));
    }

    @PostMapping
    public ApiResponse<ActivityView> create(@AuthenticationPrincipal AuthPrincipal me,
                                            @RequestBody(required = false) Map<String, Object> payload) {
        requireManage(me);
        return ApiResponse.ok(activityService.create(me.userId(), payload == null ? new java.util.HashMap<>() : payload));
    }

    @GetMapping("/{id}")
    public ApiResponse<ActivityView> get(@AuthenticationPrincipal AuthPrincipal me, @PathVariable String id) {
        requireManage(me);
        return ApiResponse.ok(activityService.getAdmin(me.userId(), canManageAll(me), id));
    }

    @PatchMapping("/{id}")
    public ApiResponse<ActivityView> update(@AuthenticationPrincipal AuthPrincipal me, @PathVariable String id,
                                            @RequestBody(required = false) Map<String, Object> payload) {
        requireManage(me);
        return ApiResponse.ok(activityService.update(me.userId(), canManageAll(me), id,
                payload == null ? new java.util.HashMap<>() : payload));
    }

    @DeleteMapping("/{id}")
    public ApiResponse<Boolean> delete(@AuthenticationPrincipal AuthPrincipal me, @PathVariable String id) {
        requireManage(me);
        activityService.delete(me.userId(), canManageAll(me), id);
        return ApiResponse.okTrue();
    }

    @PostMapping("/{id}/publish")
    public ApiResponse<ActivityView> publish(@AuthenticationPrincipal AuthPrincipal me, @PathVariable String id) {
        requireManage(me);
        return ApiResponse.ok(activityService.publish(me.userId(), canManageAll(me), id));
    }

    @PostMapping("/{id}/close")
    public ApiResponse<ActivityView> close(@AuthenticationPrincipal AuthPrincipal me, @PathVariable String id) {
        requireManage(me);
        return ApiResponse.ok(activityService.close(me.userId(), canManageAll(me), id));
    }

    @GetMapping("/{id}/registrations")
    public ApiResponse<ActivityService.RegistrationPageResult> registrations(@AuthenticationPrincipal AuthPrincipal me,
                                                                            @PathVariable String id,
                                                                            @RequestParam(required = false) String status,
                                                                            @RequestParam(required = false) String keyword,
                                                                            @RequestParam(required = false) Integer pageNo,
                                                                            @RequestParam(required = false) Integer pageSize) {
        requireManage(me);
        return ApiResponse.ok(activityService.listRegistrations(me.userId(), canManageAll(me), id, status, keyword, pageNo, pageSize));
    }

    @PostMapping("/registrations/{rid}/review")
    public ApiResponse<ActivityRegistrationView> review(@AuthenticationPrincipal AuthPrincipal me,
                                                        @PathVariable String rid,
                                                        @RequestBody Map<String, Object> payload) {
        requireManage(me);
        Object statusObj = payload == null ? null : payload.get("status");
        if (statusObj == null) throw new com.eduoj.common.error.ApiException(com.eduoj.common.error.ErrorCode.VALIDATION_FAILED, "缺少 status");
        return ApiResponse.ok(activityService.review(me.userId(), canManageAll(me), rid, String.valueOf(statusObj)));
    }

    /** 管理入口能力门槛：至少 activity.manage.own（admin 与 super 均可）；全站权由 canManageAll 决定 */
    private static void requireManage(AuthPrincipal me) {
        SecurityChecks.requireCapability(me, Capability.ACTIVITY_MANAGE_OWN);
    }

    private static boolean canManageAll(AuthPrincipal me) {
        return me != null && me.can(Capability.ACTIVITY_MANAGE_ALL);
    }
}
