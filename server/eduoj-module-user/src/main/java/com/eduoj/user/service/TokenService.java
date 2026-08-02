package com.eduoj.user.service;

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
import java.util.Date;
import java.util.List;

/**
 * JWT 签发与校验(00-接口总约定 §4):
 * 会话 12h / "记住我" 30 天;吊销名单在 Redis(登出/改密/封禁即吊销)。
 */
@Service
public class TokenService {

    private static final Duration SESSION_TTL = Duration.ofHours(12);
    private static final Duration REMEMBER_TTL = Duration.ofDays(30);
    private static final String REVOKE_KEY_PREFIX = "auth:revoked:";

    private final SecretKey key;
    private final StringRedisTemplate redis;

    public TokenService(@Value("${eduoj.jwt.secret}") String secret, StringRedisTemplate redis) {
        this.key = Keys.hmacShaKeyFor(secret.getBytes(StandardCharsets.UTF_8));
        this.redis = redis;
    }

    public String issue(Long userId, List<String> roles, boolean remember) {
        Duration ttl = remember ? REMEMBER_TTL : SESSION_TTL;
        Date now = new Date();
        return Jwts.builder()
                .id(java.util.UUID.randomUUID().toString())
                .subject(String.valueOf(userId))
                .claim("roles", roles)
                .issuedAt(now)
                .expiration(new Date(now.getTime() + ttl.toMillis()))
                .signWith(key)
                .compact();
    }

    /** 校验并返回 claims;无效/过期/已吊销返回 null,由调用方转 UNAUTHORIZED */
    public Claims verify(String token) {
        try {
            Claims claims = Jwts.parser().verifyWith(key).build()
                    .parseSignedClaims(token).getPayload();
            if (redis.hasKey(REVOKE_KEY_PREFIX + claims.getId())) return null;
            return claims;
        } catch (JwtException | IllegalArgumentException e) {
            return null;
        }
    }

    /** 吊销单个 token(登出),按 jti;TTL 给 30 天上限简化处理 */
    public void revokeById(String tokenId) {
        if (tokenId != null) redis.opsForValue().set(REVOKE_KEY_PREFIX + tokenId, "1", REMEMBER_TTL);
    }
}
