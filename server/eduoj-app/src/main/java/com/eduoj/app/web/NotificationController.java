package com.eduoj.app.web;

import com.eduoj.common.api.ApiResponse;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.infra.notification.dto.NotificationPageResult;
import com.eduoj.infra.notification.service.NotificationService;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/** 站内通知接口（登录即可） */
@RestController
@RequiredArgsConstructor
public class NotificationController {

    private final NotificationService notificationService;

    /** 通知列表（filter: all | unread） */
    @GetMapping("/api/notifications")
    public ApiResponse<NotificationPageResult> list(@AuthenticationPrincipal AuthPrincipal me,
                                                    @RequestParam(defaultValue = "all") String filter,
                                                    @RequestParam(defaultValue = "1") long pageNo,
                                                    @RequestParam(defaultValue = "20") long pageSize) {
        return ApiResponse.ok(notificationService.list(me.userId(), filter, pageNo, pageSize));
    }

    /** 未读数（铃铛角标轮询） */
    @GetMapping("/api/notifications/unread-count")
    public ApiResponse<Map<String, Long>> unreadCount(@AuthenticationPrincipal AuthPrincipal me) {
        return ApiResponse.ok(Map.of("count", notificationService.unreadCount(me.userId())));
    }

    /** 单条已读 */
    @PostMapping("/api/notifications/{id}/read")
    public ApiResponse<Boolean> markRead(@AuthenticationPrincipal AuthPrincipal me,
                                         @PathVariable("id") Long id) {
        notificationService.markRead(me.userId(), id);
        return ApiResponse.ok(true);
    }

    /** 全部已读 */
    @PostMapping("/api/notifications/read-all")
    public ApiResponse<Map<String, Integer>> markAllRead(@AuthenticationPrincipal AuthPrincipal me) {
        return ApiResponse.ok(Map.of("updated", notificationService.markAllRead(me.userId())));
    }
}
