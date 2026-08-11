package com.eduoj.user.service;

import com.eduoj.infra.system.SystemConfigService;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Comparator;
import java.util.Date;
import java.util.List;
import java.util.Map;

/**
 * JWT 签发与校验(00-接口总约定 §4):会话 12h / "记住我" 30 天;吊销名单在 Redis。
 * <p>
 * 06 §2 会话限制（maxSessions，默认 3）：签发时在 Redis 注册会话（auth:sessions:{userId} hash，
 * field=jti，value=会话信息），超限按签发时间淘汰最旧会话（其 token 立即失效）；
 * 校验时若会话限制启用，jti 不在注册表中即拒绝（覆盖「被踢出 / 改密清空」场景）。
 */
@Service
public class TokenService {

    private static final Duration SESSION_TTL = Duration.ofHours(12);
    private static final Duration REMEMBER_TTL = Duration.ofDays(30);
    private static final String REVOKE_KEY_PREFIX = "auth:revoked:";
    private static final String SESSION_KEY_PREFIX = "auth:sessions:";
    /** 用户级吊销时间戳（改角色/改密后写入，verify 按 iat 比较），TTL 覆盖最老 token 生命周期 */
    private static final String USER_REVOKE_PREFIX = "auth:user-revoked:";

    private final SecretKey key;
    private final StringRedisTemplate redis;
    private final SystemConfigService configService;
    private final ObjectMapper objectMapper;

    public TokenService(@Value("${eduoj.jwt.secret}") String secret,
                        StringRedisTemplate redis,
                        SystemConfigService configService,
                        ObjectMapper objectMapper) {
        this.key = Keys.hmacShaKeyFor(secret.getBytes(StandardCharsets.UTF_8));
        this.redis = redis;
        this.configService = configService;
        this.objectMapper = objectMapper;
    }

    /** 无设备信息签发（兼容旧调用）；会话注册表里设备为空 */
    public String issue(Long userId, List<String> roles, boolean remember) {
        return issue(userId, roles, remember, null, null);
    }

    public String issue(Long userId, List<String> roles, boolean remember, String device, String ip) {
        Duration ttl = remember ? REMEMBER_TTL : SESSION_TTL;
        Date now = new Date();
        String jti = java.util.UUID.randomUUID().toString();
        String token = Jwts.builder()
                .id(jti)
                .subject(String.valueOf(userId))
                .claim("roles", roles)
                .issuedAt(now)
                .expiration(new Date(now.getTime() + ttl.toMillis()))
                .signWith(key)
                .compact();
        registerSession(userId, jti, remember, device, ip, now);
        return token;
    }

    /** 校验并返回 claims;无效/过期/已吊销/会话被淘汰返回 null,由调用方转 UNAUTHORIZED */
    public Claims verify(String token) {
        try {
            Claims claims = Jwts.parser().verifyWith(key).build()
                    .parseSignedClaims(token).getPayload();
            if (redis.hasKey(REVOKE_KEY_PREFIX + claims.getId())) return null;
            // 用户级吊销：改角色/改密后按签发时间戳作废该用户全部旧 token（不依赖 maxSessions 会话注册表）。
            // 新登录签发（iat 晚于吊销时刻）不受影响。
            String userRevokedRaw = redis.opsForValue().get(USER_REVOKE_PREFIX + claims.getSubject());
            if (userRevokedRaw != null) {
                Date iat = claims.getIssuedAt();
                if (iat == null || iat.getTime() < Long.parseLong(userRevokedRaw)) return null;
            }
            // 会话限制启用时，校验会话注册表（被踢出 / 改密后旧 token 均不在表中）。
            // jti 不在注册表即拒绝——key 被整体删除（revokeAllForUser）或单 jti 被淘汰/登出均生效。
            int maxSessions = configService.getInt(SystemConfigService.GROUP_ACCOUNT, "maxSessions");
            if (maxSessions > 0) {
                String key = SESSION_KEY_PREFIX + claims.getSubject();
                if (!Boolean.TRUE.equals(redis.opsForHash().hasKey(key, claims.getId()))) {
                    return null;
                }
            }
            return claims;
        } catch (JwtException | IllegalArgumentException e) {
            return null;
        }
    }

    /** 吊销单个 token(登出),按 jti;TTL 给 30 天上限简化处理 */
    public void revokeById(Long userId, String tokenId) {
        if (tokenId != null) redis.opsForValue().set(REVOKE_KEY_PREFIX + tokenId, "1", REMEMBER_TTL);
        if (userId != null) redis.opsForHash().delete(SESSION_KEY_PREFIX + userId, tokenId);
    }

    /** 吊销该用户全部会话（改角色/改密/重置密码后调用）：记录用户级吊销时间戳 + 清空会话注册表 */
    public void revokeAllForUser(Long userId) {
        if (userId == null) return;
        // 用户级吊销时间戳：即使 maxSessions=0（不注册会话）也能让该用户全部旧 token（iat 早于吊销时刻）立即失效
        try {
            redis.opsForValue().set(USER_REVOKE_PREFIX + userId, String.valueOf(System.currentTimeMillis()), REMEMBER_TTL);
        } catch (Exception e) {
            org.slf4j.LoggerFactory.getLogger(TokenService.class)
                    .warn("user revoke mark failed userId={}: {}", userId, e.getMessage());
        }
        redis.delete(SESSION_KEY_PREFIX + userId);
    }

    /** 吊销该用户除 keepJti 外的全部会话（修改密码后保留当前会话、踢出其他设备） */
    public void revokeOthers(Long userId, String keepJti) {
        if (userId == null) return;
        try {
            Map<Object, Object> all = redis.opsForHash().entries(SESSION_KEY_PREFIX + userId);
            for (Object jti : all.keySet()) {
                if (!String.valueOf(jti).equals(keepJti)) {
                    redis.opsForHash().delete(SESSION_KEY_PREFIX + userId, jti);
                }
            }
        } catch (Exception e) {
            org.slf4j.LoggerFactory.getLogger(TokenService.class)
                    .warn("revoke others failed userId={}: {}", userId, e.getMessage());
        }
    }

    // ── 会话注册表 ──

    private void registerSession(Long userId, String jti, boolean remember, String device, String ip, Date now) {
        int maxSessions = configService.getInt(SystemConfigService.GROUP_ACCOUNT, "maxSessions");
        if (maxSessions <= 0) return; // 0 = 不限
        String key = SESSION_KEY_PREFIX + userId;
        Map<String, Object> session = Map.of(
                "device", device == null ? "" : device,
                "ip", ip == null ? "" : ip,
                "issuedAt", now.getTime(),
                "expiresAt", now.getTime() + (remember ? REMEMBER_TTL : SESSION_TTL).toMillis());
        try {
            redis.opsForHash().put(key, jti, objectMapper.writeValueAsString(session));
        } catch (Exception e) {
            org.slf4j.LoggerFactory.getLogger(TokenService.class)
                    .warn("session register failed userId={}: {}", userId, e.getMessage());
            return;
        }
        long size = redis.opsForHash().size(key);
        if (size > maxSessions) evictOldest(key, maxSessions);
        redis.expire(key, remember ? REMEMBER_TTL : SESSION_TTL);
    }

    /** 超限时按签发时间淘汰最旧会话（业界实践：最早会话被踢出） */
    private void evictOldest(String key, int maxSessions) {
        try {
            Map<Object, Object> all = redis.opsForHash().entries(key);
            List<Map.Entry<Object, Object>> sorted = all.entrySet().stream()
                    .sorted(Comparator.comparingLong(e -> issuedAt(String.valueOf(e.getValue()))))
                    .toList();
            int overflow = all.size() - maxSessions;
            for (int i = 0; i < overflow && i < sorted.size(); i++) {
                redis.opsForHash().delete(key, sorted.get(i).getKey());
            }
        } catch (Exception e) {
            org.slf4j.LoggerFactory.getLogger(TokenService.class)
                    .warn("session evict failed key={}: {}", key, e.getMessage());
        }
    }

    private long issuedAt(String json) {
        try {
            Map<?, ?> m = objectMapper.readValue(json, Map.class);
            Object v = m.get("issuedAt");
            return v instanceof Number n ? n.longValue() : Long.MAX_VALUE;
        } catch (Exception e) {
            return Long.MAX_VALUE;
        }
    }
}
