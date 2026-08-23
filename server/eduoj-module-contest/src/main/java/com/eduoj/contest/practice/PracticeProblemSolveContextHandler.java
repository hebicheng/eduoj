package com.eduoj.contest.practice;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.common.security.Capability;
import com.eduoj.common.security.ContextPolicy;
import com.eduoj.common.security.ProblemContextView;
import com.eduoj.common.security.ProblemNavigationView;
import com.eduoj.common.security.ProblemSolveContextHandler;
import com.eduoj.common.security.ProblemSolveContextResult;
import com.eduoj.contest.entity.ContestEntity;
import com.eduoj.contest.entity.ContestRegistrationEntity;
import com.eduoj.contest.entity.ContextProblemEntity;
import com.eduoj.contest.mapper.ContextProblemMapper;
import com.eduoj.contest.mapper.ContestRegistrationMapper;
import com.eduoj.contest.service.ContestAccess;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Objects;

/**
 * 练习做题上下文处理器（docs/23）。
 *
 * <p>承接 contextType=practice 的做题页：
 * 无时间窗校验、登录即可提交、结果实时可见（full）、管理员验题提交为 admin_test 且不计进度。
 * 与比赛/课程完全隔离：练习提交落库 contextType=practice + contextId=练习 id。
 */
@Component
@RequiredArgsConstructor
public class PracticeProblemSolveContextHandler implements ProblemSolveContextHandler {

    private final com.eduoj.contest.mapper.ContestMapper contestMapper;
    private final ContextProblemMapper contextProblemMapper;
    private final ContestRegistrationMapper contestRegistrationMapper;

    @Override
    public boolean supports(String contextType) {
        return "practice".equalsIgnoreCase(contextType);
    }

    @Override
    public ProblemSolveContextResult resolveForSolve(Long userId, Integer problemId, String contextType, String contextId) {
        if (contextId == null || contextId.isBlank()) {
            throw ApiException.notFound("练习不存在");
        }
        ContestEntity practice = contestMapper.selectById(contextId);
        if (practice == null || !"practice".equals(practice.getOrigin())) {
            throw ApiException.notFound("练习不存在");
        }
        boolean canManageAll = currentCanManageAll(userId);
        boolean isManager = ContestAccess.isManager(userId, canManageAll, practice);
        if (!isManager && "private".equals(practice.getVisibility())) {
            throw ApiException.notFound("练习不存在");
        }
        if ("archived".equals(practice.getLifecycleStatus())) {
            throw ApiException.notFound("练习不存在");
        }
        // 开放状态（对齐 ContestAccess.derivePhase）：waiting=未开放 / ended=已关闭 / 其余=开放中
        String phase = ContestAccess.derivePhase(practice);

        List<ContextProblemEntity> refs = contextProblemMapper.selectList(Wrappers.lambdaQuery(ContextProblemEntity.class)
                .eq(ContextProblemEntity::getContextType, "practice")
                .eq(ContextProblemEntity::getContextId, contextId)
                .orderByAsc(ContextProblemEntity::getLabel));
        ContextProblemEntity currentRef = refs.stream()
                .filter(ref -> Objects.equals(ref.getProblemId(), problemId))
                .findFirst()
                .orElse(null);
        if (currentRef == null) {
            throw ApiException.notFound("练习题不存在");
        }
        if (!isManager && !Boolean.TRUE.equals(currentRef.getReleased())) {
            throw ApiException.forbidden("当前题目尚未开放");
        }

        // 提交门禁（对齐比赛 ContestProblemSolveContextHandler.buildPolicy）：
        // - 管理员验题不受加入/时间窗限制；
        // - 普通用户必须「已参加练习」才能提交（docs/23 加入即确认）；
        // - 未开放 / 已关闭 均不可提交。
        boolean joined = isManager || (userId != null && hasJoined(contextId, userId));
        boolean canSubmit;
        String rejectReason = null;
        if (userId == null) {
            canSubmit = false;
            rejectReason = "需要登录后提交";
        } else if (isManager) {
            canSubmit = true;
        } else if (!joined) {
            canSubmit = false;
            rejectReason = "请先参加练习后再提交";
        } else if ("waiting".equals(phase)) {
            canSubmit = false;
            rejectReason = "练习尚未开放";
        } else if ("ended".equals(phase)) {
            canSubmit = false;
            rejectReason = "练习已关闭";
        } else {
            canSubmit = true;
        }

        ContextPolicy policy = ContextPolicy.builder()
                .canSubmit(canSubmit)
                .rejectReason(rejectReason)
                .canManageContext(isManager)
                .maxSubmissions(null)
                .scoreConsumer("practiceProgress")
                .contestRunKind(isManager ? "admin_test" : "official")
                .contestScoreEligible(!isManager)
                // 做题页题解/讨论与比赛一致：由 competitiveConfig.interaction.problemDiscussionEnabled 控制（docs/23 §3.2）
                .problemDiscussionEnabled(PracticeConfig.interactionEnabled(practice, "problemDiscussionEnabled", false))
                .timeWindow(ContextPolicy.TimeWindow.builder()
                        .start(practice.getStartAt() == null ? null : practice.getStartAt().toString())
                        .end(practice.getEndAt() == null ? null : practice.getEndAt().toString())
                        .build())
                .build();

        ProblemNavigationView navigation = ProblemNavigationView.builder()
                .prevProblemId(prevId(refs, currentRef))
                .nextProblemId(nextId(refs, currentRef))
                .listHref("/practices/" + contextId + "?tab=problems")
                .total(refs.size())
                .currentIndex(indexOf(refs, currentRef))
                .build();

        return ProblemSolveContextResult.builder()
                .policy(policy)
                .context(ProblemContextView.builder()
                        .contextType("practice")
                        .contextId(contextId)
                        .contextTitle(practice.getTitle())
                        .examMode(false)
                        .virtual(false)
                        .label(currentRef.getLabel())
                        .aliasTitle(currentRef.getAliasTitle())
                        .score(null)
                        .timeWindowStart(practice.getStartAt() == null ? null : practice.getStartAt().toString())
                        .timeWindowEnd(practice.getEndAt() == null ? null : practice.getEndAt().toString())
                        .build())
                .navigation(navigation)
                .build();
    }

    private int indexOf(List<ContextProblemEntity> refs, ContextProblemEntity ref) {
        for (int i = 0; i < refs.size(); i++) {
            if (Objects.equals(refs.get(i).getProblemId(), ref.getProblemId())) return i;
        }
        return -1;
    }

    private String prevId(List<ContextProblemEntity> refs, ContextProblemEntity ref) {
        int idx = indexOf(refs, ref);
        return idx > 0 ? String.valueOf(refs.get(idx - 1).getProblemId()) : null;
    }

    private String nextId(List<ContextProblemEntity> refs, ContextProblemEntity ref) {
        int idx = indexOf(refs, ref);
        return idx >= 0 && idx < refs.size() - 1 ? String.valueOf(refs.get(idx + 1).getProblemId()) : null;
    }

    private boolean currentCanManageAll(Long userId) {
        Object principal = SecurityContextHolder.getContext().getAuthentication() == null
                ? null
                : SecurityContextHolder.getContext().getAuthentication().getPrincipal();
        return principal instanceof AuthPrincipal me
                && Objects.equals(me.userId(), userId)
                && me.can(Capability.PRACTICE_MANAGE_ALL);
    }

    /** 用户是否已参加该练习（official 报名记录存在即视为已加入）。 */
    private boolean hasJoined(String practiceId, Long userId) {
        Long count = contestRegistrationMapper.selectCount(Wrappers.lambdaQuery(ContestRegistrationEntity.class)
                .eq(ContestRegistrationEntity::getContestId, practiceId)
                .eq(ContestRegistrationEntity::getUserId, userId)
                .eq(ContestRegistrationEntity::getVirtual, false));
        return count != null && count > 0;
    }
}
