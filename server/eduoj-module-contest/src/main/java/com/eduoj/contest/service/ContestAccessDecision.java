package com.eduoj.contest.service;

import com.eduoj.contest.entity.ContestRegistrationEntity;

/**
 * 当前用户在一场比赛中的访问决策。
 *
 * <p>密码赛的正式/虚拟参赛记录同时是已验证口令的持久凭据；除管理者外，
 * 未持有该记录的用户不能读取比赛内部资源。</p>
 */
public record ContestAccessDecision(
        boolean manager,
        boolean officialParticipant,
        boolean virtualParticipant,
        ContestRegistrationEntity virtualRegistration,
        String phase,
        String visibility,
        boolean courseActivity,
        boolean courseMember
) {
    public boolean entered() {
        return officialParticipant || virtualParticipant;
    }

    public boolean canReadOverview() {
        if (courseActivity) return manager || courseMember;
        return manager || !"private".equals(visibility);
    }

    public boolean canReadContent() {
        if (manager) return true;
        if (courseActivity) return courseMember;
        if ("private".equals(visibility)) return false;
        return entered();
    }

    public boolean isVirtualWindowActive() {
        if (!virtualParticipant || virtualRegistration == null) return false;
        var now = java.time.OffsetDateTime.now();
        var start = virtualRegistration.getVirtualStartAt();
        var end = virtualRegistration.getVirtualEndAt();
        return (start == null || !now.isBefore(start)) && (end == null || now.isBefore(end));
    }
}
