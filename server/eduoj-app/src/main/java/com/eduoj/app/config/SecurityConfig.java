package com.eduoj.app.config;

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
    private final ObjectMapper objectMapper;

    @Bean
    public SecurityFilterChain filterChain(HttpSecurity http) throws Exception {
        http.csrf(csrf -> csrf.disable())
                .cors(cors -> cors.configurationSource(corsConfigurationSource()))
                .sessionManagement(sm -> sm.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(auth -> auth
                        // 公开访问白名单（无登录态可访问）
                        .requestMatchers(
                                "/api/auth/login", "/api/auth/forgot-password", "/api/auth/reset-password",
                                "/api/auth/activate", "/api/auth/sso/**", "/api/auth/2fa/verify",
                                "/actuator/health",
                                "/v3/api-docs/**", "/swagger-ui/**", "/swagger-ui.html")
                        .permitAll()
                        .requestMatchers(HttpMethod.GET,
                                "/api/contests", "/api/contests/*",
                                "/api/contests/*/problems", "/api/contests/*/standings",
                                "/api/contests/*/announcements", "/api/contests/*/clarifications",
                                "/api/contests/*/submissions",
                                "/api/problems", "/api/problems/*", "/api/problems/random",
                                "/api/problems/*/solve", "/api/problems/*/solution", "/api/problems/*/discussions",
                                "/api/discussions/*/comments", "/api/solutions/*/comments",
                                "/api/submissions", "/api/submissions/*/stream", "/api/run/*/stream")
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
                .addFilterBefore(jwtAuthFilter, UsernamePasswordAuthenticationFilter.class);
        return http.build();
    }

    /** 开发放行 Vite 端口;生产同源部署不开放通配(接口总约定 §13) */
    @Bean
    public CorsConfigurationSource corsConfigurationSource() {
        CorsConfiguration config = new CorsConfiguration();
        config.setAllowedOrigins(List.of("http://localhost:5173"));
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
