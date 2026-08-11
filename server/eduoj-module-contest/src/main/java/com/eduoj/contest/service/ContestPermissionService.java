package com.eduoj.contest.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.eduoj.common.error.ApiException;
import com.eduoj.contest.engine.CourseActivityAccess;
import com.eduoj.contest.engine.CourseAccessDecision;
import com.eduoj.contest.entity.ContestEntity;
import com.eduoj.contest.entity.ContestRegistrationEntity;
import com.eduoj.contest.mapper.ContestRegistrationMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;

/**
 * 比赛访问策略的唯一业务入口。
 *
 * <p>所有比赛衍生资源必须先取得 {@link ContestAccessDecision}，再根据资源类型调用
 * 对应的 require 方法。前端 access 字段只能用于展示，不能替代这里的服务端校验。</p>
 */
@Service
@RequiredArgsConstructor
public class ContestPermissionService {

    private final ContestRegistrationMapper contestRegistrationMapper;
    private final ObjectProvider<CourseActivityAccess> courseActivityAccessProvider;

    public ContestAccessDecision decide(Long userId, boolean canManageAll, ContestEntity contest) {
        boolean manager = ContestAccess.isManager(userId, canManageAll, contest);
        ContestRegistrationEntity official = findRegistration(userId, contest == null ? null : contest.getId(), false);
        ContestRegistrationEntity virtual = findRegistration(userId, contest == null ? null : contest.getId(), true);
        boolean courseActivity = contest != null && "course".equals(contest.getOrigin());
        boolean courseMember = false;
        if (courseActivity && !manager) {
            CourseActivityAccess access = courseActivityAccessProvider.getIfAvailable();
            if (access != null) {
                CourseAccessDecision decision = access.decide(userId == null ? 0L : userId, contest.getId());
                courseMember = decision.courseManager() || decision.member();
            }
        }
        return new ContestAccessDecision(
                manager,
                official != null,
                virtual != null,
                virtual,
                ContestAccess.derivePhase(contest),
                contest == null ? "private" : contest.getVisibility(),
                courseActivity,
                courseMember);
    }

    public void requireOverviewRead(ContestAccessDecision decision) {
        if (!decision.canReadOverview()) {
            throw ApiException.forbidden("无权访问该比赛");
        }
    }

    public void requireContentRead(ContestAccessDecision decision) {
        requireOverviewRead(decision);
        if (!decision.canReadContent()) {
            if ("password".equals(decision.visibility())) {
                throw ApiException.forbidden("请先输入比赛口令并进入比赛");
            }
            if ("public".equals(decision.visibility())) {
                throw ApiException.forbidden("请先参加比赛后查看内容");
            }
            throw ApiException.forbidden("无权访问比赛内容");
        }
    }

    public void requireParticipant(ContestAccessDecision decision, String action) {
        requireContentRead(decision);
        if (decision.courseActivity()) {
            return;
        }
        if (!decision.manager() && !decision.entered()) {
            throw ApiException.forbidden("请先进入比赛后再" + action);
        }
    }

    private ContestRegistrationEntity findRegistration(Long userId, String contestId, boolean virtual) {
        if (userId == null || contestId == null) return null;
        return contestRegistrationMapper.selectOne(Wrappers.lambdaQuery(ContestRegistrationEntity.class)
                .eq(ContestRegistrationEntity::getContestId, contestId)
                .eq(ContestRegistrationEntity::getUserId, userId)
                .eq(ContestRegistrationEntity::getVirtual, virtual));
    }
}
