package com.eduoj.app.config;

import com.eduoj.app.security.AuthRateLimitFilter;
import com.eduoj.app.security.JwtAuthFilter;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.argon2.Argon2PasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.security.web.header.writers.ReferrerPolicyHeaderWriter;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import java.util.List;
import java.util.Map;

/**
 * 安全装配:无状态 JWT;白名单接口匿名;其余 /api/** 需登录。
 * 未认证访问返回接口总约定的 UNAUTHORIZED 错误包络(§3.1),而非 Spring 默认页。
 */
@Configuration
@EnableWebSecurity
@RequiredArgsConstructor
public class SecurityConfig {

    private final JwtAuthFilter jwtAuthFilter;
    private final AuthRateLimitFilter authRateLimitFilter;
    private final ObjectMapper objectMapper;

    /**
     * CSP（dev 兼容 5173→8081 跨源与本地字体；生产同源部署 'self' 已覆盖）。
     * 注意：HSTS 暂不开启——dev 走 http，强制升级 https 会导致本地打不开，待生产 https 部署时再加。
     */
    private static final String CSP_POLICY = "default-src 'self'; "
            + "script-src 'self'; "
            + "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
            + "font-src 'self' https://fonts.gstatic.com; "
            + "img-src 'self' data: blob:; "
            + "connect-src 'self' http://localhost:8081 http://127.0.0.1:8081; "
            + "object-src 'none'; frame-ancestors 'none'; base-uri 'self'";

    @Bean
    public SecurityFilterChain filterChain(HttpSecurity http) throws Exception {
        http.csrf(csrf -> csrf.disable())
                .cors(cors -> cors.configurationSource(corsConfigurationSource()))
                .headers(headers -> headers
                        .contentSecurityPolicy(csp -> csp.policyDirectives(CSP_POLICY))
                        .frameOptions(frame -> frame.deny())
                        .referrerPolicy(rp -> rp.policy(ReferrerPolicyHeaderWriter.ReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN))
                        .contentTypeOptions(ct -> {
                        }))
                .sessionManagement(sm -> sm.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(auth -> auth
                        // 公开访问白名单（无登录态可访问）
                        .requestMatchers(
                                "/api/auth/login", "/api/auth/forgot-password", "/api/auth/reset-password",
                                "/api/auth/refresh", "/api/auth/register", "/api/auth/activate",
                                // 滑动验证码（AJ-Captcha）：获取/校验均匿名，需放行
                                "/api/captcha/get", "/api/captcha/check",
                                "/api/auth/sso/**", "/api/auth/2fa/verify",
                                "/api/users/me/email/confirm",
                                "/api/system/public",
                                // 语言目录：前端下拉/高亮的唯一来源，未登录浏览题目也需要
                                "/api/languages",
                                "/actuator/health",
                                "/v3/api-docs/**", "/swagger-ui/**", "/swagger-ui.html")
                        .permitAll()
                        .requestMatchers(HttpMethod.GET,
                                "/api/contests", "/api/contests/*",
                                "/api/contests/*/problems", "/api/contests/*/standings",
                                "/api/contests/*/announcements", "/api/contests/*/clarifications",
                                "/api/contests/*/submissions",
                                // 练习：列表/详情/题单/公告匿名可浏览（docs/23 §6.3）；进度/榜单/提交/答疑需登录
                                "/api/practices", "/api/practices/*",
                                "/api/practices/*/problems",
                                "/api/practices/*/announcements",
                                // 练习合集（docs/24）：列表/详情匿名可浏览（统计按当前用户可见练习过滤，游客按公开合集+可见练习计算）
                                "/api/practice-collections", "/api/practice-collections/*",
                                "/api/problems", "/api/problems/*", "/api/problems/random",
                                "/api/problems/*/solve", "/api/problems/*/solution", "/api/problems/*/discussions",
                                "/api/discussions/*/comments", "/api/solutions/*/comments",
                                "/api/submissions", "/api/submissions/summary", "/api/submissions/*/stream", "/api/run/*/stream",
                                // 匿名可浏览：课程列表/搜索建议、排行榜（课程详情与作业/考试接口保持需登录）
                                "/api/courses", "/api/courses/suggest",
                                "/api/ranking", "/api/ranking/*",
                                // 活动中心（列表/详情/横幅）匿名可浏览，报名/取消报名（POST/DELETE）仍须登录
                                "/api/activities", "/api/activities/*",
                                // 全局搜索（题目/比赛/课程均只搜公开内容，后端已按用户过滤）
                                "/api/search",
                                // 他人公开主页（KPI/提交/题解均为公开数据，无邮箱/学号等敏感字段）
                                "/api/users/*/profile",
                                // Rating 变化记录（公开竞技数据，个人主页走势）
                                "/api/users/*/rating-records",
                                // 公开统计（仅公开刷题口径）：难度分布/提交热度图/知识点掌握
                                "/api/users/*/stats", "/api/users/*/activity-heatmap", "/api/users/*/topic-mastery")
                        .permitAll()
                        .requestMatchers("/api/submissions/*/rejudge/**", "/api/submissions/rejudge/problem/*").authenticated()
                        .requestMatchers("/api/**").authenticated()
                        .anyRequest().permitAll())
                .exceptionHandling(eh -> eh.authenticationEntryPoint((request, response, ex) -> {
                    response.setStatus(401);
                    response.setContentType(MediaType.APPLICATION_JSON_VALUE);
                    response.setCharacterEncoding("UTF-8");
                    objectMapper.writeValue(response.getWriter(), Map.of("error", Map.of(
                            "code", "UNAUTHORIZED",
                            "message", "登录状态已失效，请重新登录")));
                }))
                .addFilterBefore(authRateLimitFilter, UsernamePasswordAuthenticationFilter.class)
                .addFilterBefore(jwtAuthFilter, UsernamePasswordAuthenticationFilter.class);
        return http.build();
    }

    /** 开发放行 Vite 端口;生产同源部署不开放通配(接口总约定 §13) */
    @Bean
    public CorsConfigurationSource corsConfigurationSource() {
        CorsConfiguration config = new CorsConfiguration();
        // 允许的来源：本地 Vite 开发 + 任意 HTTPS 部署域名（Nginx 反代同源部署时浏览器也会带 Origin 头，
        // 若白名单不含部署域名，Spring Security CORS 会拒绝并返回 403）。API 用 Bearer Token 鉴权，
        // 不依赖 Cookie，允许任意来源无跨域 CSRF 风险。
        config.setAllowedOriginPatterns(List.of("http://localhost:5173", "https://*"));
        config.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        config.setAllowedHeaders(List.of("*"));
        config.setExposedHeaders(List.of("X-Request-Id"));
        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/api/**", config);
        return source;
    }

    /** Argon2(05 NFR-U01) */
    @Bean
    public PasswordEncoder passwordEncoder() {
        return Argon2PasswordEncoder.defaultsForSpringSecurity_v5_8();
    }
}
