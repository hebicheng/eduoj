package com.eduoj.contest.service;

import com.eduoj.common.error.ApiException;
import com.eduoj.contest.entity.ContestEntity;

import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;

/**
 * 比赛访问/管理权统一判定。
 * 封榜状态配置：competitive_config.freeze。
 * 榜单截断时间的唯一可信来源是 contest_standing_meta.freeze_at；不得在读路径
 * 由 endAt - freezeMinutes 重新推导。
 * - enabled: 是否启用赛末自动封榜策略
 * - freezeMinutes: 赛末自动封榜时长
 * - hideOwnResult: 封榜强度
 * - active: 当前是否已封榜（手动/自动都会写这里）
 * - autoTriggeredAt: 自动封榜已执行的时间；自动策略为一次性
 * contest.frozen 仅镜像 freeze.active，兼容旧查询。
 */
public final class ContestAccess {
    private ContestAccess() {}

    /**
     * 比赛衍生相位(统一真相源): waiting / running / ended / archived。
     * v2: draft → waiting;兼容存量 draft 数据。
     */
    public static String derivePhase(ContestEntity contest) {
        if (contest == null) return "archived";
        String lifecycle = contest.getLifecycleStatus();
        if ("archived".equals(lifecycle)) return "archived";
        OffsetDateTime now = OffsetDateTime.now();
        if (contest.getStartAt() != null && now.isBefore(contest.getStartAt())) return "waiting";
        if (contest.getEndAt() != null && !now.isBefore(contest.getEndAt())) return "ended";
        return "running";
    }

    public static boolean isManager(Long userId, boolean canManageAll, ContestEntity contest) {
        if (canManageAll) return true;
        if (userId == null || contest == null) return false;
        return Objects.equals(contest.getCreatorId(), userId);
    }

    public static void ensureManage(Long userId, boolean canManageAll, ContestEntity contest) {
        if (userId == null) throw ApiException.unauthorized();
        if (!isManager(userId, canManageAll, contest)) {
            throw ApiException.forbidden("无权管理该比赛");
        }
    }

    public static Map<String, Object> freezeConfig(ContestEntity contest) {
        Map<String, Object> freeze = new LinkedHashMap<>();
        Map<String, Object> competitive = contest == null ? null : contest.getCompetitiveConfig();
        Object raw = competitive == null ? null : competitive.get("freeze");
        if (raw instanceof Map<?, ?> map) {
            for (Map.Entry<?, ?> e : map.entrySet()) {
                if (e.getKey() != null) freeze.put(String.valueOf(e.getKey()), e.getValue());
            }
        }
        // 兼容：若历史只有 contest.frozen=true，迁移到 active
        boolean legacyFrozen = contest != null && Boolean.TRUE.equals(contest.getFrozen());
        freeze.putIfAbsent("enabled", false);
        freeze.putIfAbsent("freezeMinutes", 60);
        freeze.putIfAbsent("hideOwnResult", false);
        freeze.putIfAbsent("autoTriggeredAt", null);
        freeze.putIfAbsent("active", legacyFrozen);
        return freeze;
    }

    public static boolean freezeActive(ContestEntity contest) {
        return bool(freezeConfig(contest).get("active"));
    }

    public static boolean freezePolicyEnabled(ContestEntity contest) {
        return bool(freezeConfig(contest).get("enabled"));
    }

    public static int freezeMinutes(ContestEntity contest) {
        return Math.max(0, intOr(freezeConfig(contest).get("freezeMinutes"), 60));
    }

    public static boolean hideOwnResult(ContestEntity contest) {
        return bool(freezeConfig(contest).get("hideOwnResult"));
    }

    public static void setFreezeActive(ContestEntity contest, boolean active) {
        if (contest == null) return;
        Map<String, Object> competitive = contest.getCompetitiveConfig() == null
                ? new LinkedHashMap<>()
                : new LinkedHashMap<>(contest.getCompetitiveConfig());
        Map<String, Object> freeze = freezeConfig(contest);
        freeze.put("active", active);
        competitive.put("freeze", freeze);
        contest.setCompetitiveConfig(competitive);
        contest.setFrozen(active);
    }

    public static void putFreezeConfig(ContestEntity contest, Map<String, Object> freezePatch) {
        if (contest == null || freezePatch == null) return;
        Map<String, Object> competitive = contest.getCompetitiveConfig() == null
                ? new LinkedHashMap<>()
                : new LinkedHashMap<>(contest.getCompetitiveConfig());
        Map<String, Object> freeze = freezeConfig(contest);
        for (Map.Entry<String, Object> e : freezePatch.entrySet()) {
            if (e.getKey() != null) freeze.put(e.getKey(), e.getValue());
        }
        // 若未显式给 active，保持/同步镜像
        if (!freeze.containsKey("active")) {
            freeze.put("active", Boolean.TRUE.equals(contest.getFrozen()));
        }
        competitive.put("freeze", freeze);
        contest.setCompetitiveConfig(competitive);
        contest.setFrozen(bool(freeze.get("active")));
    }

    public static void syncFrozenMirror(ContestEntity contest) {
        if (contest == null) return;
        contest.setFrozen(freezeActive(contest));
    }

    private static boolean bool(Object raw) {
        if (raw instanceof Boolean b) return b;
        if (raw == null) return false;
        return Boolean.parseBoolean(String.valueOf(raw));
    }

    private static int intOr(Object raw, int def) {
        if (raw instanceof Number n) return n.intValue();
        if (raw == null) return def;
        try {
            return Integer.parseInt(String.valueOf(raw));
        } catch (Exception ex) {
            return def;
        }
    }
}
