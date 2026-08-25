package com.eduoj.user.service;

import com.eduoj.infra.system.SystemConfigService;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.stereotype.Service;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Comparator;
import java.util.Date;
import java.util.List;
import java.util.Map;

/**
 * JWT 签发与校验(00-接口总约定 §4):会话滑动过期——记住我 30 天无操作 / 否则 12 小时无操作才退出,
 * 活跃用户每次续期都会把会话向后滑动（绝对上限登录起 30 天），不会在固定时长被硬打断;吊销名单在 Redis。
 * <p>
 * 会话模型（注册表 v2）：每次登录生成一个会话 id（sid），access 与 refresh 均绑定该 sid，
 * 会话注册表（auth:sessions:{userId} hash，field=sid）是会话的唯一事实源。
 * <ul>
 *   <li>access：短时效（默认 1h，可配 eduoj.jwt.access-ttl-minutes），jti=sid；校验时 sid 需在注册表中，会话被挤/踢即失效。</li>
 *   <li>refresh：长时效（记住我 30 天 / 否则 12h），jti=每次轮转的新值；续期时用 Lua 原子校验注册表条目中的 refreshJti 并换代，
 *       旧 refresh 立即作废；重放已轮转的 refresh 触发该会话吊销（防窃取）。</li>
 * </ul>
 * 由此恢复「硬踢」语义：maxSessions 超限按登录时间淘汰最旧会话（整条条目删除，access/refresh 同时失效）；
 * revokeAllForUser（改角色/改密/重置/禁用）按 iat 作废该用户全部旧 token；改密 revokeOthers 删除其他会话条目
 * 并黑名单其 refresh，被踢设备无法用 refresh 复活。
 */
@Service
public class TokenService {

    private static final Duration SESSION_TTL = Duration.ofHours(12);
    private static final Duration REMEMBER_TTL = Duration.ofDays(30);
    private static final String REVOKE_KEY_PREFIX = "auth:revoked:";
    private static final String SESSION_KEY_PREFIX = "auth:sessions:";
    /** 用户级吊销时间戳（改角色/改密后写入，verify 按 iat 比较），TTL 覆盖最老 token 生命周期 */
    private static final String USER_REVOKE_PREFIX = "auth:user-revoked:";
    /** 上一代 refresh 的宽容窗口（毫秒）：客户端并发刷新时允许旧代 refresh 短暂出现，不误判为重放 */
    private static final long REUSE_GRACE_MS = 60_000;

    /**
     * 会话续期原子脚本（校验 + 轮转一把锁完成，防并发双换代/重放）。
     * KEYS[1]=auth:sessions:{userId}，KEYS[2]=auth:revoked: 前缀；
     * ARGV[1]=sid，ARGV[2]=本次提交 refreshJti，ARGV[3]=新 refreshJti，ARGV[4]=now(ms)，
     * ARGV[5]=会话过期(ms)，ARGV[6]=remember("1"/"0")，ARGV[7]=注册表 hash TTL(秒，30 天兜底)，
     * ARGV[8]=黑名单 TTL(秒)，ARGV[9]=宽容窗口(ms)。
     * 返回：新/当前 refreshJti=成功；"0"=重放已吊销该会话；"-1"=会话不存在。
     */
    private static final String ROTATE_LUA = """
            local raw = redis.call('HGET', KEYS[1], ARGV[1])
            if not raw then return '-1' end
            local e = cjson.decode(raw)
            local now = tonumber(ARGV[4])
            if e.refreshJti == ARGV[2] then
              -- 旧代 refresh 不主动拉黑：交给注册表绑定（entry.refreshJti 换代后旧值自然失效）
              -- + 宽容窗口（上一代 60s 内视为并发）处理，避免多标签页兜底场景误判重放。
              e.prevRefreshJti = e.refreshJti
              e.prevRefreshAt = now
              e.refreshJti = ARGV[3]
              e.expiresAt = tonumber(ARGV[5])
              e.remember = ARGV[6] == '1'
              redis.call('HSET', KEYS[1], ARGV[1], cjson.encode(e))
              redis.call('EXPIRE', KEYS[1], tonumber(ARGV[7]))
              return ARGV[3]
            elseif e.prevRefreshJti == ARGV[2] and (now - (e.prevRefreshAt or 0)) < tonumber(ARGV[9]) then
              return e.refreshJti
            else
              redis.call('SET', KEYS[2] .. ARGV[2], '1', 'EX', ARGV[8])
              redis.call('SET', KEYS[2] .. e.refreshJti, '1', 'EX', ARGV[8])
              redis.call('SET', KEYS[2] .. ARGV[1], '1', 'EX', ARGV[8])
              redis.call('HDEL', KEYS[1], ARGV[1])
              return '0'
            end
            """;

    private static final org.slf4j.Logger log = org.slf4j.LoggerFactory.getLogger(TokenService.class);

    private final SecretKey key;
    private final StringRedisTemplate redis;
    private final SystemConfigService configService;
    private final ObjectMapper objectMapper;
    private final Duration accessTtl;

    public TokenService(@Value("${eduoj.jwt.secret}") String secret,
                        @Value("${eduoj.jwt.access-ttl-minutes:60}") long accessTtlMinutes,
                        StringRedisTemplate redis,
                        SystemConfigService configService,
                        ObjectMapper objectMapper) {
        this.key = Keys.hmacShaKeyFor(secret.getBytes(StandardCharsets.UTF_8));
        this.redis = redis;
        this.configService = configService;
        this.objectMapper = objectMapper;
        this.accessTtl = Duration.ofMinutes(accessTtlMinutes);
    }

    /** 无设备信息签发（兼容旧调用）；会话注册表里设备为空 */
    public String issue(Long userId, List<String> roles, boolean remember) {
        return issue(userId, roles, remember, null, null);
    }

    public String issue(Long userId, List<String> roles, boolean remember, String device, String ip) {
        return issueWithRefresh(userId, roles, remember, device, ip).accessToken();
    }

    /**
     * 登录签发一对令牌：access（短时效，用于接口鉴权）+ refresh（长时效，用于静默续期），绑定同一会话 sid。
     * 每次续期轮转 refresh，旧 refresh 立即作废；会话时长由 refresh TTL（12h / 记住我 30 天）决定。
     */
    public Tokens issueWithRefresh(Long userId, List<String> roles, boolean remember, String device, String ip) {
        Duration refreshTtl = remember ? REMEMBER_TTL : SESSION_TTL;   // 记住我 → refresh 30 天，否则 12h
        Date now = new Date();
        String sid = java.util.UUID.randomUUID().toString();
        String refreshJti = java.util.UUID.randomUUID().toString();
        String access = buildToken(userId, roles, sid, sid, "access", accessTtl, now);
        String refresh = buildToken(userId, roles, refreshJti, sid, "refresh", refreshTtl, now);
        registerSession(userId, sid, remember, refreshJti, device, ip, now);
        return new Tokens(access, refresh);
    }

    /**
     * 用 refresh token 换发新的 access + 轮转 refresh。
     * 成功返回 RefreshResult；refresh 明确失效 / 会话被吊销 / 重放返回 null（调用方转 401）。
     */
    public RefreshResult refreshAccess(String refreshToken, String device, String ip) {
        Claims claims = verifyRefresh(refreshToken);
        if (claims == null) return null;
        Long userId = Long.parseLong(claims.getSubject());
        String sid = claims.get("sid", String.class);
        if (sid == null) return null; // 旧版无 sid 的 refresh：无法轮转，强制重新登录
        @SuppressWarnings("unchecked")
        List<String> roles = claims.get("roles", List.class);
        Date now = new Date();
        long nowMs = now.getTime();
        // 读取会话条目（remember / 会话过期时间），并清理已过期会话
        // opsForHash().get 的类型参数 HV 无入参可推断，需显式类型见证，否则退化为 Object
        String raw = redis.<String, String>opsForHash().get(SESSION_KEY_PREFIX + userId, sid);
        SessionEntry entry = parseEntry(raw);
        if (entry == null) return null;
        if (entry.expiresAt() == null || entry.expiresAt() <= nowMs) {
            redis.opsForHash().delete(SESSION_KEY_PREFIX + userId, sid);
            return null;
        }
        // 滑动过期：续期把会话延长为"最后活动 + 会话时长"（记住我 30 天 / 否则 12 小时），
        // 并受绝对上限约束（登录起 30 天）：活跃用户不会被固定时长硬墙打断，同时兜底会话无限续期。
        long idleTtlMs = Boolean.TRUE.equals(entry.remember()) ? REMEMBER_TTL.toMillis() : SESSION_TTL.toMillis();
        long capMs = (entry.issuedAt() == null ? nowMs : entry.issuedAt()) + REMEMBER_TTL.toMillis();
        long newExpiresAt = Math.min(nowMs + idleTtlMs, capMs);
        if (newExpiresAt <= nowMs) { // 已达绝对上限，强制重新登录
            redis.opsForHash().delete(SESSION_KEY_PREFIX + userId, sid);
            return null;
        }
        String presentedJti = claims.getId();
        String newRefreshJti = java.util.UUID.randomUUID().toString();
        String access = buildToken(userId, roles, sid, sid, "access", accessTtl, now);
        String rotatedJti = rotateSession(userId, sid, presentedJti, newRefreshJti,
                Boolean.TRUE.equals(entry.remember()), now, newExpiresAt);
        if (rotatedJti == null || "0".equals(rotatedJti) || "-1".equals(rotatedJti)) {
            if ("0".equals(rotatedJti)) {
                log.warn("refresh token reuse detected userId={} sid={} → 该会话已吊销", userId, sid);
            }
            return null;
        }
        // 轮转成功 → 按滑动后的过期时间签发；宽容窗口（并发未换代）→ 沿用条目当前过期时间
        boolean rotated = newRefreshJti.equals(rotatedJti);
        long tokenExpiresAt = rotated ? newExpiresAt : entry.expiresAt();
        Duration remaining = Duration.ofMillis(Math.max(1, tokenExpiresAt - nowMs));
        String refresh = buildToken(userId, roles, rotatedJti, sid, "refresh", remaining, now);
        return new RefreshResult(access, refresh);
    }

    /** 构建带 type / sid 声明的 JWT（access / refresh 区分，供 verify 与 verifyRefresh 区分校验） */
    private String buildToken(Long userId, List<String> roles, String jti, String sid, String type, Duration ttl, Date now) {
        return Jwts.builder()
                .id(jti)
                .subject(String.valueOf(userId))
                .claim("roles", roles)
                .claim("sid", sid)
                .claim("type", type)
                .issuedAt(now)
                .expiration(new Date(now.getTime() + ttl.toMillis()))
                .signWith(key)
                .compact();
    }

    /** access / refresh 令牌对 */
    public record Tokens(String accessToken, String refreshToken) {}

    /** 续期结果：新 access + 当前有效 refresh（轮转后为新值） */
    public record RefreshResult(String accessToken, String refreshToken) {}

    /** 会话注册表条目（Redis hash 中 field=sid 的 value） */
    public record SessionEntry(Long issuedAt, Long expiresAt, Boolean remember,
                               String refreshJti, String prevRefreshJti, Long prevRefreshAt,
                               String device, String ip) {
        static SessionEntry of(long issuedAt, long expiresAt, boolean remember, String refreshJti,
                               String device, String ip) {
            return new SessionEntry(issuedAt, expiresAt, remember, refreshJti, "", 0L,
                    device == null ? "" : device, ip == null ? "" : ip);
        }
    }

    /** 校验 access token 并返回 claims;无效/过期/已吊销/会话被淘汰/类型不符返回 null */
    public Claims verify(String token) {
        Claims claims = parseClaims(token);
        if (claims == null) return null;
        String type = claims.get("type", String.class);
        // 兼容登录前签发、无 type 声明的旧 token（缺省视为 access）
        if (type != null && !"access".equals(type)) return null;
        String sid = claims.get("sid", String.class);
        if (sid == null) sid = claims.getId(); // 兼容旧 access：无 sid 时按 jti 校验注册表
        return validateClaims(claims, sid, true);
    }

    /** 校验 refresh token 并返回 claims;类型不符或任何失效场景返回 null（注册表绑定在 refreshAccess 中原子校验） */
    public Claims verifyRefresh(String token) {
        Claims claims = parseClaims(token);
        if (claims == null) return null;
        if (!"refresh".equals(claims.get("type", String.class))) return null;
        String sid = claims.get("sid", String.class);
        if (sid == null) return null; // 旧 refresh 无 sid，无法参与轮转
        return validateClaims(claims, sid, false);
    }

    private Claims parseClaims(String token) {
        try {
            return Jwts.parser().verifyWith(key).build()
                    .parseSignedClaims(token).getPayload();
        } catch (JwtException | IllegalArgumentException e) {
            return null;
        }
    }

    /** 黑名单 / 用户级吊销 / (可选)会话注册表 校验 */
    private Claims validateClaims(Claims claims, String sid, boolean checkSessionRegistry) {
        if (redis.hasKey(REVOKE_KEY_PREFIX + claims.getId())) return null;
        // 用户级吊销：改角色/改密后按签发时间戳作废该用户全部旧 token（不依赖 maxSessions 会话注册表）。
        // 新登录签发（iat 晚于吊销时刻）不受影响。
        String userRevokedRaw = redis.opsForValue().get(USER_REVOKE_PREFIX + claims.getSubject());
        if (userRevokedRaw != null) {
            Date iat = claims.getIssuedAt();
            if (iat == null || iat.getTime() < Long.parseLong(userRevokedRaw)) return null;
        }
        // 会话限制启用时，校验会话注册表（被踢出 / 改密后旧 token 均不在表中）。
        // sid 不在注册表即拒绝——key 被整体删除（revokeAllForUser）或单 sid 被淘汰/登出均生效。
        if (checkSessionRegistry) {
            int maxSessions = configService.getInt(SystemConfigService.GROUP_ACCOUNT, "maxSessions");
            if (maxSessions > 0) {
                String key = SESSION_KEY_PREFIX + claims.getSubject();
                if (!Boolean.TRUE.equals(redis.opsForHash().hasKey(key, sid))) {
                    return null;
                }
            }
        }
        return claims;
    }

    /** 吊销单个会话（登出/重放），按 sid：黑名单 access(jti=sid) + 删会话条目 */
    public void revokeById(Long userId, String tokenId) {
        if (tokenId != null) redis.opsForValue().set(REVOKE_KEY_PREFIX + tokenId, "1", REMEMBER_TTL);
        if (userId != null) redis.opsForHash().delete(SESSION_KEY_PREFIX + userId, tokenId);
    }

    /** 登出时吊销 refresh：黑名单其 jti + 吊销所属会话（sid），解析失败则忽略 */
    public void revokeRefresh(String refreshToken) {
        try {
            Claims claims = Jwts.parser().verifyWith(key).build()
                    .parseSignedClaims(refreshToken).getPayload();
            Long userId = Long.parseLong(claims.getSubject());
            String sid = claims.get("sid", String.class);
            if (sid != null) {
                revokeById(userId, sid); // 黑名单 sid + 删会话条目
                if (claims.getId() != null) {
                    redis.opsForValue().set(REVOKE_KEY_PREFIX + claims.getId(), "1", REMEMBER_TTL);
                }
            } else if (claims.getId() != null) {
                redis.opsForValue().set(REVOKE_KEY_PREFIX + claims.getId(), "1", REMEMBER_TTL);
            }
        } catch (JwtException | IllegalArgumentException ignored) {
            // 非法/过期 refresh：无需处理，本就不可用
        }
    }

    /** 吊销该用户全部会话（改角色/改密/重置密码/禁用后调用）：记录用户级吊销时间戳 + 清空会话注册表 */
    public void revokeAllForUser(Long userId) {
        if (userId == null) return;
        // 用户级吊销时间戳：即使 maxSessions=0（不注册会话）也能让该用户全部旧 token（iat 早于吊销时刻）立即失效
        try {
            redis.opsForValue().set(USER_REVOKE_PREFIX + userId, String.valueOf(System.currentTimeMillis()), REMEMBER_TTL);
        } catch (Exception e) {
            log.warn("user revoke mark failed userId={}: {}", userId, e.getMessage());
        }
        redis.delete(SESSION_KEY_PREFIX + userId);
    }

    /** 吊销该用户除 keepSid 外的全部会话（修改密码后保留当前会话、踢出其他设备） */
    public void revokeOthers(Long userId, String keepSid) {
        if (userId == null) return;
        try {
            Map<Object, Object> all = redis.opsForHash().entries(SESSION_KEY_PREFIX + userId);
            for (Object sidObj : all.keySet()) {
                String sid = String.valueOf(sidObj);
                if (sid.equals(keepSid)) continue;
                SessionEntry entry = parseEntry(String.valueOf(all.get(sidObj)));
                if (entry != null && entry.refreshJti() != null) {
                    redis.opsForValue().set(REVOKE_KEY_PREFIX + entry.refreshJti(), "1", REMEMBER_TTL);
                }
                redis.opsForHash().delete(SESSION_KEY_PREFIX + userId, sid);
            }
        } catch (Exception e) {
            log.warn("revoke others failed userId={}: {}", userId, e.getMessage());
        }
    }

    // ── 会话注册表 ──

    /** 登录登记一个会话条目（总是登记，refresh 轮转/吊销依赖条目存在）；超限时淘汰最旧会话 */
    private void registerSession(Long userId, String sid, boolean remember, String refreshJti, String device, String ip, Date now) {
        String key = SESSION_KEY_PREFIX + userId;
        long expiresAt = now.getTime() + (remember ? REMEMBER_TTL : SESSION_TTL).toMillis();
        SessionEntry entry = SessionEntry.of(now.getTime(), expiresAt, remember, refreshJti, device, ip);
        try {
            redis.opsForHash().put(key, sid, objectMapper.writeValueAsString(entry));
        } catch (Exception e) {
            log.warn("session register failed userId={}: {}", userId, e.getMessage());
            return;
        }
        // 惰性清理已过期/损坏条目，避免残留条目占用 maxSessions 名额
        sweepExpired(key, now.getTime());
        int maxSessions = configService.getInt(SystemConfigService.GROUP_ACCOUNT, "maxSessions");
        if (maxSessions > 0) {
            long size = redis.opsForHash().size(key);
            if (size > maxSessions) evictOldest(key, maxSessions);
        }
        // hash TTL 用最长会话期兜底（30 天）：同一账号混合"记住我/非记住我"设备时，
        // 避免短会话的过期时间把长会话条目提前清掉；过期条目靠 sweepExpired/refreshAccess 惰性清理
        redis.expire(key, REMEMBER_TTL);
    }

    /** 惰性清理已过期/损坏的会话条目（Redis hash 无逐字段 TTL，靠此保证 maxSessions 计数准确） */
    private void sweepExpired(String key, long now) {
        try {
            Map<Object, Object> all = redis.opsForHash().entries(key);
            for (Map.Entry<Object, Object> e : all.entrySet()) {
                SessionEntry entry = parseEntry(String.valueOf(e.getValue()));
                if (entry == null || entry.expiresAt() == null || entry.expiresAt() <= now) {
                    redis.opsForHash().delete(key, String.valueOf(e.getKey()));
                }
            }
        } catch (Exception e) {
            log.warn("session sweep failed key={}: {}", key, e.getMessage());
        }
    }

    /** 超限时按登录时间淘汰最旧会话（业界实践：最早会话被踢出，access/refresh 一并失效） */
    private void evictOldest(String key, int maxSessions) {
        try {
            Map<Object, Object> all = redis.opsForHash().entries(key);
            List<Map.Entry<Object, Object>> sorted = all.entrySet().stream()
                    .sorted(Comparator.comparingLong(e -> issuedAt(String.valueOf(e.getValue()))))
                    .toList();
            int overflow = all.size() - maxSessions;
            for (int i = 0; i < overflow && i < sorted.size(); i++) {
                Map.Entry<Object, Object> e = sorted.get(i);
                SessionEntry entry = parseEntry(String.valueOf(e.getValue()));
                if (entry != null && entry.refreshJti() != null) {
                    redis.opsForValue().set(REVOKE_KEY_PREFIX + entry.refreshJti(), "1", REMEMBER_TTL);
                }
                redis.opsForHash().delete(key, String.valueOf(e.getKey()));
            }
        } catch (Exception e) {
            log.warn("session evict failed key={}: {}", key, e.getMessage());
        }
    }

    /** 续期原子轮转（Lua），返回新/当前 refreshJti；重放返回 "0"；会话不存在返回 "-1" */
    private String rotateSession(Long userId, String sid, String presentedJti, String newRefreshJti,
                                 boolean remember, Date now, long expiresAt) {
        try {
            DefaultRedisScript<String> script = new DefaultRedisScript<>(ROTATE_LUA, String.class);
            return redis.execute(script,
                    List.of(SESSION_KEY_PREFIX + userId, REVOKE_KEY_PREFIX),
                    sid, presentedJti, newRefreshJti,
                    String.valueOf(now.getTime()), String.valueOf(expiresAt),
                    remember ? "1" : "0", String.valueOf(REMEMBER_TTL.toSeconds()),
                    String.valueOf(REMEMBER_TTL.toSeconds()), String.valueOf(REUSE_GRACE_MS));
        } catch (Exception e) {
            log.warn("refresh rotate failed userId={}: {}", userId, e.getMessage());
            return null;
        }
    }

    private SessionEntry parseEntry(String json) {
        if (json == null) return null;
        try {
            return objectMapper.readValue(json, SessionEntry.class);
        } catch (Exception e) {
            return null;
        }
    }

    private long issuedAt(String json) {
        SessionEntry e = parseEntry(json);
        return e == null || e.issuedAt() == null ? Long.MAX_VALUE : e.issuedAt();
    }
}
