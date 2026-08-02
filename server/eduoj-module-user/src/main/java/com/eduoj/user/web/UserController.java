package com.eduoj.user.web;

import com.eduoj.common.api.ApiResponse;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.user.dto.UserView;
import com.eduoj.user.service.UserService;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/**
 * 用户管理接口（05 §5.3，对齐前端 SuperUsersPage 契约）：
 * 列表 / 创建 / 更新 / 禁用 / 批量导入 / 角色分配。
 * 权限在 UserService 内按能力码裁决（USER_LIST_ALL 等）。
 */
@RestController
@RequiredArgsConstructor
public class UserController {

    private final UserService userService;

    @GetMapping("/api/users")
    public ApiResponse<List<UserView>> list(@AuthenticationPrincipal AuthPrincipal me,
                                            @RequestParam(required = false) String keyword) {
        return ApiResponse.ok(userService.list(me, keyword));
    }

    @PostMapping("/api/users")
    public ApiResponse<UserView> create(@AuthenticationPrincipal AuthPrincipal me,
                                        @RequestBody Map<String, Object> payload) {
        return ApiResponse.ok(userService.create(me, payload));
    }

    @PatchMapping("/api/users/{id}")
    public ApiResponse<UserView> update(@AuthenticationPrincipal AuthPrincipal me,
                                        @PathVariable Long id,
                                        @RequestBody Map<String, Object> payload) {
        return ApiResponse.ok(userService.update(me, id, payload));
    }

    @PostMapping("/api/users/{id}/disable")
    public ApiResponse<UserView> disable(@AuthenticationPrincipal AuthPrincipal me,
                                         @PathVariable Long id,
                                         @RequestBody(required = false) Map<String, Object> body) {
        boolean disabled = body != null && Boolean.TRUE.equals(body.get("disabled"));
        return ApiResponse.ok(userService.setDisabled(me, id, disabled));
    }

    @PostMapping("/api/users/import")
    public ApiResponse<List<UserView>> importUsers(@AuthenticationPrincipal AuthPrincipal me,
                                                   @RequestBody Map<String, Object> payload) {
        return ApiResponse.ok(userService.importUsers(me, payload));
    }

    @PostMapping("/api/users/{id}/roles")
    public ApiResponse<UserView> assignRole(@AuthenticationPrincipal AuthPrincipal me,
                                            @PathVariable Long id,
                                            @RequestBody Map<String, Object> payload) {
        return ApiResponse.ok(userService.assignRole(me, id, String.valueOf(payload.get("role"))));
    }
}
