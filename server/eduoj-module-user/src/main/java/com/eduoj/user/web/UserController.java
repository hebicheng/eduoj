package com.eduoj.user.web;

import com.eduoj.common.api.ApiResponse;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.user.dto.ImportResult;
import com.eduoj.user.dto.UserListResult;
import com.eduoj.user.dto.UserView;
import com.eduoj.user.service.AuthService;
import com.eduoj.user.service.UserService;
import jakarta.validation.constraints.NotBlank;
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
    private final AuthService authService;

    public record EmailChangeRequest(@NotBlank String newEmail) {}

    public record EmailChangeConfirmRequest(@NotBlank String token) {}

    @GetMapping("/api/users")
    public ApiResponse<UserListResult> list(@AuthenticationPrincipal AuthPrincipal me,
                                            @RequestParam(required = false, name = "keyword") String keyword,
                                            @RequestParam(required = false, name = "role") String role,
                                            @RequestParam(required = false, name = "status") String status,
                                            @RequestParam(required = false, name = "pageNo") Long pageNo,
                                            @RequestParam(required = false, name = "pageSize") Long pageSize) {
        return ApiResponse.ok(userService.list(me, keyword, role, status, pageNo, pageSize));
    }

    /** 用户公开资料（全局搜索/个人中心查看他人；登录即可，仅公开字段） */
    @GetMapping("/api/users/{id}/profile")
    public ApiResponse<Map<String, Object>> publicProfile(@AuthenticationPrincipal AuthPrincipal me,
                                                          @PathVariable("id") Long id) {
        return ApiResponse.ok(userService.publicProfile(id));
    }

    @PostMapping("/api/users")
    public ApiResponse<UserView> create(@AuthenticationPrincipal AuthPrincipal me,
                                        @RequestBody Map<String, Object> payload) {
        return ApiResponse.ok(userService.create(me, payload));
    }

    @PatchMapping("/api/users/{id}")
    public ApiResponse<UserView> update(@AuthenticationPrincipal AuthPrincipal me,
                                        @PathVariable("id") Long id,
                                        @RequestBody Map<String, Object> payload) {
        return ApiResponse.ok(userService.update(me, id, payload));
    }

    /** 本人更新资料（个人中心：姓名/班级/头像），精确路径优先于 /api/users/{id}；邮箱修改走邮件确认流程 */
    @PatchMapping("/api/users/me")
    public ApiResponse<UserView> updateMe(@AuthenticationPrincipal AuthPrincipal me,
                                          @RequestBody Map<String, Object> payload) {
        return ApiResponse.ok(userService.updateSelf(me, payload));
    }

    /** 发起改邮箱（需登录）：向新邮箱发确认邮件，sent=是否真正发出（邮件不可用时 false） */
    @PostMapping("/api/users/me/email")
    public ApiResponse<Map<String, Object>> requestEmailChange(@AuthenticationPrincipal AuthPrincipal me,
                                                               @RequestBody @jakarta.validation.Valid EmailChangeRequest req) {
        if (me == null) throw ApiException.unauthorized();
        boolean sent = authService.requestEmailChange(me.userId(), req.newEmail());
        return ApiResponse.ok(Map.of("sent", sent));
    }

    /** 确认改邮箱（匿名白名单，点邮件链接访问）：一次性 token，成功后新邮箱生效 */
    @PostMapping("/api/users/me/email/confirm")
    public ApiResponse<Boolean> confirmEmailChange(@RequestBody @jakarta.validation.Valid EmailChangeConfirmRequest req) {
        authService.confirmEmailChange(req.token());
        return ApiResponse.okTrue();
    }

    /** 当前待确认新邮箱（需登录）：profile 页展示"待验证"状态；无申请返回 null */
    @GetMapping("/api/users/me/email-change")
    public ApiResponse<Map<String, Object>> pendingEmailChange(@AuthenticationPrincipal AuthPrincipal me) {
        if (me == null) throw ApiException.unauthorized();
        // Map.of 不允许 null 值；pendingEmail 无申请时为 null
        return ApiResponse.ok(java.util.Collections.singletonMap("pendingEmail",
                authService.pendingEmailOf(me.userId())));
    }

    @PostMapping("/api/users/{id}/disable")
    public ApiResponse<UserView> disable(@AuthenticationPrincipal AuthPrincipal me,
                                         @PathVariable("id") Long id,
                                         @RequestBody(required = false) Map<String, Object> body) {
        boolean disabled = body != null && Boolean.TRUE.equals(body.get("disabled"));
        return ApiResponse.ok(userService.setDisabled(me, id, disabled));
    }

    /** 管理员激活账号（inactive/pending → active），权限与禁用一致 */
    @PostMapping("/api/users/{id}/activate")
    public ApiResponse<UserView> activate(@AuthenticationPrincipal AuthPrincipal me,
                                          @PathVariable("id") Long id) {
        return ApiResponse.ok(userService.activate(me, id));
    }

    @PostMapping("/api/users/import")
    public ApiResponse<ImportResult> importUsers(@AuthenticationPrincipal AuthPrincipal me,
                                                   @RequestBody Map<String, Object> payload) {
        return ApiResponse.ok(userService.importUsers(me, payload));
    }

    @PostMapping("/api/users/{id}/roles")
    public ApiResponse<UserView> assignRole(@AuthenticationPrincipal AuthPrincipal me,
                                            @PathVariable("id") Long id,
                                            @RequestBody Map<String, Object> payload) {
        @SuppressWarnings("unchecked")
        List<String> roles = payload.get("roles") instanceof List<?> list
                ? (List<String>) list
                : List.of(String.valueOf(payload.getOrDefault("role", "user")));
        return ApiResponse.ok(userService.assignRole(me, id, roles));
    }

    @PostMapping("/api/users/{id}/reset-password")
    public ApiResponse<Map<String, Object>> resetPassword(@AuthenticationPrincipal AuthPrincipal me,
                                                          @PathVariable("id") Long id) {
        return ApiResponse.ok(userService.resetPassword(me, id));
    }
}
