package com.eduoj.user.web;

import com.eduoj.common.api.ApiResponse;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.user.dto.UserCreateResult;
import com.eduoj.user.dto.UserListResult;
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
    public ApiResponse<UserListResult> list(@AuthenticationPrincipal AuthPrincipal me,
                                            @RequestParam(required = false, name = "keyword") String keyword,
                                            @RequestParam(required = false, name = "role") String role,
                                            @RequestParam(required = false, name = "status") String status,
                                            @RequestParam(required = false, name = "pageNo") Long pageNo,
                                            @RequestParam(required = false, name = "pageSize") Long pageSize) {
        return ApiResponse.ok(userService.list(me, keyword, role, status, pageNo, pageSize));
    }

    @PostMapping("/api/users")
    public ApiResponse<UserCreateResult> create(@AuthenticationPrincipal AuthPrincipal me,
                                        @RequestBody Map<String, Object> payload) {
        return ApiResponse.ok(userService.create(me, payload));
    }

    @PatchMapping("/api/users/{id}")
    public ApiResponse<UserView> update(@AuthenticationPrincipal AuthPrincipal me,
                                        @PathVariable("id") Long id,
                                        @RequestBody Map<String, Object> payload) {
        return ApiResponse.ok(userService.update(me, id, payload));
    }

    @PostMapping("/api/users/{id}/disable")
    public ApiResponse<UserView> disable(@AuthenticationPrincipal AuthPrincipal me,
                                         @PathVariable("id") Long id,
                                         @RequestBody(required = false) Map<String, Object> body) {
        boolean disabled = body != null && Boolean.TRUE.equals(body.get("disabled"));
        return ApiResponse.ok(userService.setDisabled(me, id, disabled));
    }

    @PostMapping("/api/users/import")
    public ApiResponse<List<UserCreateResult>> importUsers(@AuthenticationPrincipal AuthPrincipal me,
                                                   @RequestBody Map<String, Object> payload) {
        return ApiResponse.ok(userService.importUsers(me, payload));
    }

    @PostMapping("/api/users/{id}/roles")
    public ApiResponse<UserView> assignRole(@AuthenticationPrincipal AuthPrincipal me,
                                            @PathVariable("id") Long id,
                                            @RequestBody Map<String, Object> payload) {
        return ApiResponse.ok(userService.assignRole(me, id, String.valueOf(payload.get("role"))));
    }

    @PostMapping("/api/users/{id}/reset-password")
    public ApiResponse<Map<String, Object>> resetPassword(@AuthenticationPrincipal AuthPrincipal me,
                                                          @PathVariable("id") Long id) {
        return ApiResponse.ok(userService.resetPassword(me, id));
    }
}
