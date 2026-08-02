package com.eduoj.app.security;

import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.submission.service.StreamTicketService;
import com.eduoj.user.service.TokenService;
import io.jsonwebtoken.Claims;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.List;
import java.util.Optional;

/**
 * Bearer Token / 一次性 ticket 鉴权。
 * <p>
 * 1. 普通接口：{@code Authorization: Bearer <jwt>} 校验 + 放 SecurityContext。
 * 2. SSE 端点（{@code /api/submissions/{id}/stream} 或 {@code /api/run/{id}/stream}）：
 *    EventSource 无法带 header，前端通过一次性 ticket query 参数校验身份。
 *    ticket 校验通过 → 把 AuthPrincipal 放 SecurityContext → 放行。
 *    ticket 无效 → 不设置 SecurityContext，由 SecurityConfig 的 authenticated() 拦截。
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class JwtAuthFilter extends OncePerRequestFilter {

    private final TokenService tokenService;
    private final StreamTicketService streamTicketService;

    /** SSE stream 端点前缀（允许 ticket-based 鉴权） */
    private static final String SUBMISSION_STREAM_PREFIX = "/api/submissions/";
    private static final String SUBMISSION_STREAM_SUFFIX = "/stream";
    private static final String RUN_STREAM_PREFIX = "/api/run/";
    private static final String RUN_STREAM_SUFFIX = "/stream";
    private static final String CONTEST_STREAM_PREFIX = "/api/contests/";
    private static final String CONTEST_STREAM_SUFFIX = "/standings/stream";
    private static final String TICKET_PARAM = "ticket";

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
                                    FilterChain chain) throws ServletException, IOException {
        // 2. 先尝 ticket-based（SSE 场景）
        String uri = request.getRequestURI();
        String ticket = request.getParameter(TICKET_PARAM);
        if (ticket != null && !ticket.isBlank() && isStreamPath(uri)) {
            Optional<StreamTicketService.TicketClaims> claims = streamTicketService.consume(ticket);
            if (claims.isPresent()) {
                StreamTicketService.TicketClaims c = claims.get();
                if (!matchesStreamTarget(uri, c)) {
                    log.warn("SSE stream ticket target mismatch uri={} targetId={} kind={}", uri, c.targetId(), c.runKind());
                    chain.doFilter(request, response);
                    return;
                }
                List<String> roles = List.of("user");
                var authorities = roles.stream().map(r -> new SimpleGrantedAuthority("ROLE_" + r)).toList();
                var auth = new UsernamePasswordAuthenticationToken(
                        new AuthPrincipal(c.userId(), roles, "ticket:" + ticket), null, authorities);
                SecurityContextHolder.getContext().setAuthentication(auth);
                log.debug("SSE stream authenticated via ticket userId={} targetId={}", c.userId(), c.targetId());
                chain.doFilter(request, response);
                return;
            }
        }

        // 1. JWT Bearer 鉴权（标准路径）
        String header = request.getHeader("Authorization");
        if (header != null && header.startsWith("Bearer ")) {
            Claims claims = tokenService.verify(header.substring(7));
            if (claims != null) {
                Long userId = Long.valueOf(claims.getSubject());
                @SuppressWarnings("unchecked")
                List<String> roles = claims.get("roles", List.class);
                var authorities = roles == null ? List.<SimpleGrantedAuthority>of()
                        : roles.stream().map(r -> new SimpleGrantedAuthority("ROLE_" + r)).toList();
                var auth = new UsernamePasswordAuthenticationToken(
                        new AuthPrincipal(userId, roles, claims.getId()), null, authorities);
                SecurityContextHolder.getContext().setAuthentication(auth);
            }
        }
        chain.doFilter(request, response);
    }

    private boolean isStreamPath(String uri) {
        if (uri == null) return false;
        // /api/submissions/{id}/stream
        if (uri.contains(SUBMISSION_STREAM_PREFIX) && uri.endsWith(SUBMISSION_STREAM_SUFFIX)) {
            return true;
        }
        // /api/run/{id}/stream
        if (uri.contains(RUN_STREAM_PREFIX) && uri.endsWith(RUN_STREAM_SUFFIX)) {
            return true;
        }
        // /api/contests/{id}/standings/stream
        if (uri.contains(CONTEST_STREAM_PREFIX) && uri.endsWith(CONTEST_STREAM_SUFFIX)) {
            return true;
        }
        return false;
    }

    private boolean matchesStreamTarget(String uri, StreamTicketService.TicketClaims claims) {
        if (uri == null || claims == null) return false;
        if (claims.isSubmit()) {
            return uri.equals(SUBMISSION_STREAM_PREFIX + claims.targetId() + SUBMISSION_STREAM_SUFFIX);
        }
        if (claims.isRun()) {
            return uri.equals(RUN_STREAM_PREFIX + claims.targetId() + RUN_STREAM_SUFFIX);
        }
        if (claims.isContest()) {
            return uri.equals(CONTEST_STREAM_PREFIX + claims.targetId() + CONTEST_STREAM_SUFFIX);
        }
        return false;
    }
}
