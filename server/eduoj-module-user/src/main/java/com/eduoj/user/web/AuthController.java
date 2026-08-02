package com.eduoj.user.web;

import com.eduoj.common.api.ApiResponse;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.user.dto.UserView;
import com.eduoj.user.service.AuthService;
import com.eduoj.user.service.TokenService;
import jakarta.validation.constraints.NotBlank;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

/**
 * 认证接口(05 §5.1/§5.2):POST /api/auth/login、POST /api/auth/logout、GET /api/users/me。
 */
@RestController
@RequiredArgsConstructor
public class AuthController {

    private final AuthService authService;
    private final TokenService tokenService;

    public record LoginRequest(@NotBlank String username, @NotBlank String password, Boolean remember) {}

    @PostMapping("/api/auth/login")
    public ApiResponse<Map<String, Object>> login(@RequestBody @jakarta.validation.Valid LoginRequest req) {
        AuthService.LoginResult result = authService.login(
                req.username(), req.password(), Boolean.TRUE.equals(req.remember()));
        return ApiResponse.ok(Map.of(
                "token", result.token(),
                "user", UserView.from(result.user())));
    }

    @PostMapping("/api/auth/logout")
    public ApiResponse<Boolean> logout(@AuthenticationPrincipal AuthPrincipal principal) {
        if (principal != null) tokenService.revokeById(principal.tokenId());
        return ApiResponse.okTrue();
    }

    @GetMapping("/api/users/me")
    public ApiResponse<UserView> me(@AuthenticationPrincipal AuthPrincipal principal) {
        return ApiResponse.ok(UserView.from(authService.requireUser(principal.userId())));
    }

    /** 前端 session.me() 调用的别名(与 /api/users/me 同逻辑) */
    @GetMapping("/api/auth/me")
    public ApiResponse<UserView> authMe(@AuthenticationPrincipal AuthPrincipal principal) {
        return me(principal);
    }
}
