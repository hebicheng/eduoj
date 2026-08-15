package com.eduoj.contest.cache;

import com.eduoj.contest.dto.StandingView;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.StringRedisTemplate;

import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

/**
 * 比赛榜单 Redis 缓存(cache-aside,invalidation)。
 *
 * <p>缓存策略:
 * <ul>
 *   <li>key = {@code standings:{contestId}:manager:{incV|noV}} (live,供超管/管理员))
 *   <li>key = {@code standings:{contestId}:user:{incV|noV}}   (普通用户 live 视图)</li>
 *   <li>key = {@code standings:{contestId}:frozen:{version}:{incV|noV}} (封榜公开快照,TTL 30 天)</li>
 *   <li>live TTL = 30s + 主动失效；冻结快照封榜瞬间预热写入(30 天 TTL)，解封时显式删除，可重建</li>
 * </ul>
 *
 * <p>失效规则:
 * <ul>
 *   <li>提交终态 → 失效 manager key(管理员立刻看到新榜);用户 key <b>仅</b>在无效/解封时失效</li>
 *   <li>封榜 → 写入无 TTL 冻结快照，并失效全部 live key</li>
 *   <li>解封 → 刷双方 key(用户立刻看到最新;管理员重新预热)</li>
 *   <li>全量重放/recompute → 刷双方 key</li>
 * </ul>
 */
@Slf4j
public class ContestStandingCache {

    // v3：正式+虚拟统一混排（旧 v2 缓存是"正式在前、虚拟偏移"的分组排名格式，必须换 key 强制失效）
    private static final String KEY_PREFIX = "standings:v3:";
    /** TTL 与前端轮询周期对齐(30s);极端情况下最多滞后一个周期 */
    private static final Duration TTL = Duration.ofSeconds(30);
    /** frozen 快照可由 freeze_at + 提交记录重建，30 天用于控制 Redis 长期堆积 */
    private static final Duration FROZEN_TTL = Duration.ofDays(30);

    private final StringRedisTemplate redis;
    private final ObjectMapper objectMapper;

    public ContestStandingCache(StringRedisTemplate redis) {
        this.redis = redis;
        this.objectMapper = new ObjectMapper()
                .registerModule(new JavaTimeModule())
                .disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS);
    }

    public StandingView get(String contestId, boolean includeVirtual, boolean manager) {
        try {
            String json = redis.opsForValue().get(key(contestId, includeVirtual, manager));
            if (json == null || json.isBlank()) return null;
            return objectMapper.readValue(json, StandingView.class);
        } catch (Exception e) {
            log.debug("standings cache decode failed contestId={}: {}", contestId, e.getMessage());
            return null;
        }
    }

    public void put(String contestId, boolean includeVirtual, boolean manager, StandingView view) {
        try {
            if (view == null) return;
            view.setMe(null);
            if (view.getRows() != null) {
                for (StandingView.StandingRowView row : view.getRows()) row.setMe(false);
            }
            String json = objectMapper.writeValueAsString(view);
            redis.opsForValue().set(key(contestId, includeVirtual, manager), json, TTL);
        } catch (Exception e) {
            log.warn("standings cache write failed contestId={}: {}", contestId, e.getMessage());
        }
    }

    public StandingView getFrozen(String contestId, boolean includeVirtual, OffsetDateTime freezeAt) {
        if (freezeAt == null) return null;
        try {
            String json = redis.opsForValue().get(frozenKey(contestId, includeVirtual, freezeAt));
            if (json == null || json.isBlank()) return null;
            return objectMapper.readValue(json, StandingView.class);
        } catch (Exception e) {
            log.debug("frozen standings cache decode failed contestId={}: {}", contestId, e.getMessage());
            return null;
        }
    }

    public void putFrozen(String contestId, boolean includeVirtual, OffsetDateTime freezeAt, StandingView view) {
        if (freezeAt == null || view == null) return;
        try {
            view.setMe(null);
            if (view.getRows() != null) {
                for (StandingView.StandingRowView row : view.getRows()) row.setMe(false);
            }
            redis.opsForValue().set(
                    frozenKey(contestId, includeVirtual, freezeAt),
                    objectMapper.writeValueAsString(view),
                    FROZEN_TTL);
        } catch (Exception e) {
            log.warn("frozen standings cache write failed contestId={}: {}", contestId, e.getMessage());
        }
    }

    public void evictFrozen(String contestId, OffsetDateTime freezeAt) {
        if (freezeAt == null) return;
        try {
            redis.delete(List.of(
                    frozenKey(contestId, false, freezeAt),
                    frozenKey(contestId, true, freezeAt)
            ));
        } catch (Exception e) {
            log.warn("frozen standings cache evict failed contestId={}: {}", contestId, e.getMessage());
        }
    }

    /** 仅失效某个冻结快照变体（如含虚拟版）——虚拟参赛在封榜后发生，其行数据变化不应波及 noV 正式快照 */
    public void evictFrozenVariant(String contestId, OffsetDateTime freezeAt, boolean includeVirtual) {
        if (freezeAt == null) return;
        try {
            redis.delete(frozenKey(contestId, includeVirtual, freezeAt));
        } catch (Exception e) {
            log.warn("frozen standings cache evict variant failed contestId={}: {}", contestId, e.getMessage());
        }
    }

    /** 提交终态后:同时失效 manager + 用户视图（普通用户不封榜也要实时看到新榜，不再依赖 30s TTL 兜底） */
    public void evictForSubmission(String contestId) {
        try {
            List<String> keys = new ArrayList<>(4);
            keys.add(key(contestId, false, true));
            keys.add(key(contestId, true, true));
            keys.add(key(contestId, false, false));
            keys.add(key(contestId, true, false));
            redis.delete(keys);
        } catch (Exception e) {
            log.warn("standings cache evict(submission) failed contestId={}: {}", contestId, e.getMessage());
        }
    }

    /** 封榜/解封/重算后:同时失效 manager + 用户视图(视图变化双方都刷) */
    public void evictAll(String contestId) {
        try {
            List<String> keys = new ArrayList<>(4);
            keys.add(key(contestId, false, true));
            keys.add(key(contestId, true, true));
            keys.add(key(contestId, false, false));
            keys.add(key(contestId, true, false));
            redis.delete(keys);
        } catch (Exception e) {
            log.warn("standings cache evict(all) failed contestId={}: {}", contestId, e.getMessage());
        }
    }

    /** 比赛删除后:清掉该比赛全部榜单缓存(含冻结快照 key,避免孤儿残留) */
    public void evictContest(String contestId) {
        try {
            Set<String> keys = redis.keys(KEY_PREFIX + contestId + "*");
            if (keys != null && !keys.isEmpty()) {
                redis.delete(keys);
            }
        } catch (Exception e) {
            log.warn("standings cache evict(contest) failed contestId={}: {}", contestId, e.getMessage());
        }
    }

    // ── dirty 标记（榜单增量更新失败的补偿凭据，docs/18 T5/T6） ──
    // 必须存 Redis 而非 DB：增量更新失败时 DB 事务回滚会一并撤销 DB 里的标记；
    // Redis 标记不受回滚影响，由 ContestScheduleJob 15s 扫描兜底全量重放。

    private static final String DIRTY_PREFIX = "standing:dirty:";
    private static final Duration DIRTY_TTL = Duration.ofHours(1);

    /**
     * 标记榜单需要全量重放（幂等；失败重试会刷新 TTL 续期，避免 1h 后兜底静默失效）。
     * 内部降级：Redis 不可用时仅日志，绝不抛异常（调用方在 catch 里依赖此方法不炸）。
     */
    public void markDirty(String contestId) {
        if (contestId == null || contestId.isBlank()) return;
        try {
            redis.opsForValue().set(DIRTY_PREFIX + contestId, "1", DIRTY_TTL);
        } catch (Exception e) {
            log.warn("markDirty failed contestId={}: {}", contestId, e.getMessage());
        }
    }

    /** 列出所有待重放的比赛 id（异常路径才产生，量小；keys 扫描可接受） */
    public List<String> listDirtyContestIds() {
        try {
            return redis.keys(DIRTY_PREFIX + "*").stream()
                    .map(k -> k.substring(DIRTY_PREFIX.length()))
                    .toList();
        } catch (Exception e) {
            log.warn("listDirty failed: {}", e.getMessage());
            return List.of();
        }
    }

    public void clearDirty(String contestId) {
        if (contestId == null || contestId.isBlank()) return;
        try {
            redis.delete(DIRTY_PREFIX + contestId);
        } catch (Exception e) {
            log.warn("clearDirty failed contestId={}: {}", contestId, e.getMessage());
        }
    }

    private String key(String contestId, boolean includeVirtual, boolean manager) {
        return KEY_PREFIX + contestId + (includeVirtual ? ":incV" : ":noV") + (manager ? ":mgr" : ":user");
    }

    private String frozenKey(String contestId, boolean includeVirtual, OffsetDateTime freezeAt) {
        return KEY_PREFIX + contestId + ":frozen:" + freezeAt.toInstant().toEpochMilli()
                + (includeVirtual ? ":incV" : ":noV");
    }
}
