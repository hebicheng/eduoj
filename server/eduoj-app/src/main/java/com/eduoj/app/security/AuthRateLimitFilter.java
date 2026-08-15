package com.eduoj.app.security;

import com.eduoj.contest.service.TrustedClientIpResolver;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.time.Duration;
import java.util.Map;

/**
 * 认证类接口的 IP 维度限流（暴力破解 / 批量注册 / 重置邮件轰炸防护）。
 * <p>
 * 固定窗口（按分钟切片），对登录 / 注册 / 忘记密码 / 重置密码的每次请求计数；
 * 超限返回 429（TOO_MANY_REQUESTS）。与账号维度的失败锁定互补：
 * 账号维度防"单账号爆破"，IP 维度防"换账号无限试"。
 * <p>
 * 阈值按业界常见值：登录 10 次/分钟/IP；注册/忘记密码/重置密码 5 次/分钟/IP。
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class AuthRateLimitFilter extends OncePerRequestFilter {

    private final StringRedisTemplate redis;
    private final ObjectMapper objectMapper;
    private final TrustedClientIpResolver clientIpResolver;

    private static final int WINDOW_SECONDS = 60;
    private static final Map<String, Integer> LIMITS = Map.of(
            "/api/auth/login", 10,
            "/api/auth/register", 5,
            "/api/auth/forgot-password", 5,
            "/api/auth/reset-password", 5
    );

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
                                    FilterChain chain) throws ServletException, IOException {
        String uri = request.getRequestURI();
        if (!HttpMethod.POST.matches(request.getMethod()) || !LIMITS.containsKey(uri)) {
            chain.doFilter(request, response);
            return;
        }
        int limit = LIMITS.get(uri);
        String ip = clientIp(request);
        long window = System.currentTimeMillis() / 1000 / WINDOW_SECONDS;
        String key = "auth:ratelimit:" + ip + ":" + uri + ":" + window;
        try {
            Long count = redis.opsForValue().increment(key);
            if (count != null && count == 1L) {
                redis.expire(key, Duration.ofSeconds(WINDOW_SECONDS));
            }
            if (count != null && count > limit) {
                log.warn("auth rate limited ip={} uri={} count={}", ip, uri, count);
                response.setStatus(429);
                response.setContentType(MediaType.APPLICATION_JSON_VALUE);
                response.setCharacterEncoding("UTF-8");
                objectMapper.writeValue(response.getWriter(), Map.of("error", Map.of(
                        "code", "TOO_MANY_REQUESTS",
                        "message", "请求过于频繁，请稍后再试")));
                return;
            }
        } catch (Exception e) {
            // Redis 不可用时放行（限流降级，不阻断认证）
            log.warn("auth rate limit redis error: {}", e.getMessage());
        }
        chain.doFilter(request, response);
    }

    /**
     * 客户端 IP：经 TrustedClientIpResolver 恢复真实 IP——
     * 仅当 TCP 对端在 eduoj.security.trusted-proxy-cidrs 中时才信任 Forwarded/XFF，
     * 否则直接使用 remoteAddr，防止攻击者伪造 X-Forwarded-For 逐个换 IP 绕过限流。
     */
    private String clientIp(HttpServletRequest request) {
        String ip = clientIpResolver.resolve(request);
        return (ip == null || ip.isBlank()) ? "unknown" : ip;
    }
}
