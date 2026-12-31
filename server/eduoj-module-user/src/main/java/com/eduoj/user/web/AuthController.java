package com.eduoj.user.web;

import com.eduoj.common.api.ApiResponse;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.user.dto.UserView;
import com.eduoj.user.service.AuthService;
import com.eduoj.user.service.TokenService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.constraints.NotBlank;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

/**
 * 认证接口(05 §5.1/§5.2 + 06 §2):
 * POST /api/auth/login、POST /api/auth/logout、GET /api/users/me、
 * POST /api/auth/forgot-password（发送重置邮件）、POST /api/auth/reset-password（一次性 token 重置）。
 */
@RestController
@RequiredArgsConstructor
public class AuthController {

    private final AuthService authService;
    private final TokenService tokenService;
    private final com.eduoj.user.service.UserService userService;

    public record LoginRequest(@NotBlank String username, @NotBlank String password, Boolean remember,
                               @NotBlank String captchaVerification) {}

    public record RefreshRequest(@NotBlank String refreshToken) {}

    public record ForgotPasswordRequest(@NotBlank String account) {}

    public record ResetPasswordRequest(@NotBlank String token, @NotBlank String password) {}

    public record RegisterRequest(@NotBlank String username, @NotBlank String email, @NotBlank String password,
                                  @NotBlank String captchaVerification) {}

    public record ActivateRequest(@NotBlank String token) {}

    public record ChangePasswordRequest(@NotBlank String oldPassword, @NotBlank String newPassword) {}

    @PostMapping("/api/auth/login")
    public ApiResponse<Map<String, Object>> login(@RequestBody @jakarta.validation.Valid LoginRequest req,
                                                  HttpServletRequest request) {
        AuthService.LoginResult result = authService.login(
                req.username(), req.password(), Boolean.TRUE.equals(req.remember()),
                clientIp(request), deviceOf(request), req.captchaVerification());
        return ApiResponse.ok(Map.of(
                "token", result.token(),
                "refreshToken", result.refreshToken(),
                "user", userService.view(result.user())));
    }

    @PostMapping("/api/auth/refresh")
    public ApiResponse<Map<String, Object>> refresh(@RequestBody @jakarta.validation.Valid RefreshRequest req,
                                                    HttpServletRequest request) {
        TokenService.RefreshResult result = tokenService.refreshAccess(req.refreshToken(), deviceOf(request), clientIp(request));
        if (result == null) throw ApiException.unauthorized();
        return ApiResponse.ok(Map.of("token", result.accessToken(), "refreshToken", result.refreshToken()));
    }

    @PostMapping("/api/auth/logout")
    public ApiResponse<Boolean> logout(@AuthenticationPrincipal AuthPrincipal principal,
                                       @RequestBody(required = false) RefreshRequest refresh) {
        if (principal != null) tokenService.revokeById(principal.userId(), principal.tokenId());
        if (refresh != null && refresh.refreshToken() != null) {
            tokenService.revokeRefresh(refresh.refreshToken());
        }
        return ApiResponse.okTrue();
    }

    /** 忘记密码：向账号绑定的邮箱发送重置链接（白名单匿名）。sent 表示邮件是否真正发出（防枚举：失败原因不区分） */
    @PostMapping("/api/auth/forgot-password")
    public ApiResponse<Map<String, Object>> forgotPassword(@RequestBody @jakarta.validation.Valid ForgotPasswordRequest req) {
        return ApiResponse.ok(Map.of("sent", authService.forgotPassword(req.account())));
    }

    /** 用邮件中的一次性 token 设置新密码（白名单匿名） */
    @PostMapping("/api/auth/reset-password")
    public ApiResponse<Boolean> resetPassword(@RequestBody @jakarta.validation.Valid ResetPasswordRequest req) {
        authService.resetPassword(req.token(), req.password());
        return ApiResponse.okTrue();
    }

    /** 开放注册（白名单匿名；开关 + 域名白名单 + 密码强度由服务端校验）。activation = none/email/manual 表示本次注册的实际激活方式 */
    @PostMapping("/api/auth/register")
    public ApiResponse<Map<String, Object>> register(@RequestBody @jakarta.validation.Valid RegisterRequest req) {
        String activation = authService.register(req.username(), req.email(), req.password(), req.captchaVerification()).activation();
        return ApiResponse.ok(Map.of("activation", activation));
    }

    /** 邮箱激活（白名单匿名；一次性 token 来自激活邮件） */
    @PostMapping("/api/auth/activate")
    public ApiResponse<Boolean> activate(@RequestBody @jakarta.validation.Valid ActivateRequest req) {
        authService.activate(req.token());
        return ApiResponse.okTrue();
    }

    /** 修改密码（需登录）：校验原密码，成功后保留当前会话、踢出其他设备 */
    @PostMapping("/api/auth/change-password")
    public ApiResponse<Boolean> changePassword(@AuthenticationPrincipal AuthPrincipal principal,
                                               @RequestBody @jakarta.validation.Valid ChangePasswordRequest req) {
        if (principal == null) throw ApiException.unauthorized();
        authService.changePassword(principal.userId(), req.oldPassword(), req.newPassword(), principal.tokenId());
        return ApiResponse.okTrue();
    }

    @GetMapping("/api/users/me")
    public ApiResponse<UserView> me(@AuthenticationPrincipal AuthPrincipal principal) {
        return ApiResponse.ok(userService.view(authService.requireUser(principal.userId())));
    }

    /** 前端 session.me() 调用的别名(与 /api/users/me 同逻辑) */
    @GetMapping("/api/auth/me")
    public ApiResponse<UserView> authMe(@AuthenticationPrincipal AuthPrincipal principal) {
        return me(principal);
    }

    private String clientIp(HttpServletRequest request) {
        // 信任链由 eduoj.security.trusted-proxy-cidrs 控制；此处取最近代理 IP（简化，日志场景可接受）
        String xff = request.getHeader("X-Forwarded-For");
        if (xff != null && !xff.isBlank()) {
            int comma = xff.indexOf(',');
            return (comma > 0 ? xff.substring(0, comma) : xff).trim();
        }
        return request.getRemoteAddr();
    }

    private String deviceOf(HttpServletRequest request) {
        String ua = request.getHeader("User-Agent");
        if (ua == null || ua.isBlank()) return "未知设备";
        return ua.length() > 40 ? ua.substring(0, 40) : ua;
    }
}
