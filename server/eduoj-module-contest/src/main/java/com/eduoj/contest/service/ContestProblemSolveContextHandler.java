package com.eduoj.contest.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.common.security.Capability;
import com.eduoj.common.security.ContextPolicy;
import com.eduoj.common.security.ProblemSolveContextHandler;
import com.eduoj.contest.entity.ContestEntity;
import com.eduoj.contest.entity.ContestRegistrationEntity;
import com.eduoj.contest.entity.ContestStandingMetaEntity;
import com.eduoj.contest.entity.ContextProblemEntity;
import com.eduoj.contest.mapper.ContestMapper;
import com.eduoj.contest.mapper.ContestStandingMetaMapper;
import com.eduoj.contest.mapper.ContextProblemMapper;
import com.eduoj.common.security.ProblemContextView;
import com.eduoj.common.security.ProblemNavigationView;
import com.eduoj.common.security.ProblemSolveContextResult;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

@Component
@RequiredArgsConstructor
public class ContestProblemSolveContextHandler implements ProblemSolveContextHandler {

    private static final Set<String> RESULT_VISIBILITIES = Set.of("full", "cases", "summary", "submitted");

    private final ContestMapper contestMapper;
    private final ContextProblemMapper contextProblemMapper;
    private final ContestStandingMetaMapper standingMetaMapper;
    private final ContestPermissionService contestPermissionService;
    private final ContestExamService contestExamService;
    private final CourseActivityGuard courseActivityGuard;
    private final org.springframework.beans.factory.ObjectProvider<com.eduoj.contest.engine.CourseActivityAccess> courseActivityAccessProvider;

    @Override
    public boolean supports(String contextType) {
        // 仅承接 contest 上下文；课程考试(exam)由 course 模块 CourseProblemSolveContextHandler 承接
        return "contest".equalsIgnoreCase(contextType);
    }

    @Override
    public ProblemSolveContextResult resolveForSolve(Long userId, Integer problemId, String contextType, String contextId) {
        if (contextId == null || contextId.isBlank()) {
            throw ApiException.notFound("比赛不存在");
        }
        ContestEntity contest = contestMapper.selectById(contextId);
        if (contest == null) throw ApiException.notFound("比赛不存在");
        // T15: 课程活动(origin=course)必须走课程成员校验——防外部用户以 contextType=contest
        // 绕门禁做题并计入作业榜单（非成员 404；成员做题不要求成绩发布）
        courseActivityGuard.guardCourseRead(userId, currentCanManageAll(userId), contextId, false);
        // P1-2（docs/19）：课程活动提交门控——与课程壳层同一语义（assignment.status=published + 时间窗），
        // 防作业 close/grade 后仍经比赛路径提交改分
        if ("course".equals(contest.getOrigin())) {
            com.eduoj.contest.engine.CourseActivityAccess access = courseActivityAccessProvider.getIfAvailable();
            if (access == null) {
                throw ApiException.notFound("比赛不存在"); // contest 独立部署（无课程实现）安全默认
            }
            com.eduoj.contest.engine.SubmitDecision submit =
                    access.decideSubmit(userId == null ? 0L : userId, contextId);
            if (!submit.canSubmit()) {
                throw ApiException.forbidden(submit.rejectReason() == null ? "作业/考试当前不可提交" : submit.rejectReason());
            }
        }

        ContestAccessDecision decision = contestPermissionService.decide(userId, currentCanManageAll(userId), contest);
        boolean isManager = decision.manager();
        contestPermissionService.requireContentRead(decision);
        contestExamService.requireActiveSession(userId, currentCanManageAll(userId), contest);

        List<ContextProblemEntity> refs = contextProblemMapper.selectList(Wrappers.lambdaQuery(ContextProblemEntity.class)
                .eq(ContextProblemEntity::getContextType, "contest")
                .eq(ContextProblemEntity::getContextId, contextId)
                .orderByAsc(ContextProblemEntity::getLabel));
        ContextProblemEntity currentRef = refs.stream()
                .filter(ref -> Objects.equals(ref.getProblemId(), problemId))
                .findFirst()
                .orElse(null);
        if (currentRef == null) {
            throw ApiException.notFound("比赛题不存在");
        }

        ContestRegistrationEntity virtualReg = decision.virtualRegistration();
        boolean registeredOfficial = decision.officialParticipant();
        boolean registeredVirtual = decision.virtualParticipant();
        boolean participant = isManager || registeredOfficial || registeredVirtual;
        String phase = decision.phase();
        if (!isManager) {
            // v2: waiting/running 可查看;archived 不可
            if ("archived".equals(phase)) {
                throw ApiException.notFound("比赛不存在");
            }
            // v2: 免报名;waiting 不可看题,running 可看,ended 仅参赛者可回顾
            if ("waiting".equals(phase)) {
                throw ApiException.forbidden("比赛尚未开始");
            }
            if (!Boolean.TRUE.equals(currentRef.getReleased()) && !"ended".equals(phase) && !registeredVirtual) {
                throw ApiException.forbidden("当前赛题尚未开放");
            }
            if ("ended".equals(phase) && !participant) {
                throw ApiException.forbidden("比赛已结束,仅参赛者可回顾赛题");
            }
        }

        List<ContextProblemEntity> visibleRefs = refs.stream()
                .filter(ref -> isManager || Boolean.TRUE.equals(ref.getReleased()) || "ended".equals(phase) || registeredVirtual)
                .toList();

        String resultVisibility = isManager ? "full" : resolveResultVisibility(contest);
        String resultVisibilityAfterAt = null;
        String resultVisibilityAfter = null;
        // 虚拟赛始终看自己完整结果；正式赛封榜可隐藏
        if (!registeredVirtual && ContestAccess.freezeActive(contest) && ContestAccess.hideOwnResult(contest) && !isManager) {
            ContestStandingMetaEntity meta = standingMetaMapper.selectById(contest.getId());
            if (meta == null || meta.getFreezeAt() == null) {
                throw ApiException.conflict("封榜状态缺少持久化 freeze_at");
            }
            resultVisibilityAfterAt = meta.getFreezeAt().toString();
            resultVisibilityAfter = "submitted";
        }

        ContextPolicy policy = buildPolicy(userId, contest, currentRef, resultVisibility, resultVisibilityAfterAt,
                resultVisibilityAfter, isManager,
                registeredOfficial, registeredVirtual, virtualReg, phase);

        String windowStart = contest.getStartAt() == null ? null : contest.getStartAt().toString();
        String windowEnd = contest.getEndAt() == null ? null : contest.getEndAt().toString();
        if (registeredVirtual && virtualReg != null) {
            windowStart = virtualReg.getVirtualStartAt() == null ? null : virtualReg.getVirtualStartAt().toString();
            windowEnd = virtualReg.getVirtualEndAt() == null ? null : virtualReg.getVirtualEndAt().toString();
        }

        return ProblemSolveContextResult.builder()
                .policy(policy)
                .context(ProblemContextView.builder()
                        .contextType("contest")
                        .contextId(contextId)
                        .contextTitle(contest.getTitle())
                        .examMode(Boolean.TRUE.equals(contest.getExamMode()))
                        .virtual(registeredVirtual)
                        .label(currentRef.getLabel())
                        .aliasTitle(currentRef.getAliasTitle())
                        // 分值仅对 OI 赛制有意义：ACM 按 AC 数+罚时计榜，不向选手暴露题目分值
                        .score("OI".equalsIgnoreCase(contest.getFormat()) ? currentRef.getScore() : null)
                        .timeWindowStart(windowStart)
                        .timeWindowEnd(windowEnd)
                        .build())
                .navigation(buildNavigation(contextId, problemId, visibleRefs))
                .build();
    }

    private ContextPolicy buildPolicy(Long userId, ContestEntity contest, ContextProblemEntity ref,
                                      String resultVisibility, String resultVisibilityAfterAt, String resultVisibilityAfter,
                                      boolean isManager,
                                      boolean registeredOfficial, boolean registeredVirtual,
                                      ContestRegistrationEntity virtualReg, String phase) {
        boolean released = Boolean.TRUE.equals(ref.getReleased());
        String rejectReason = null;
        boolean canSubmit = false;
        OffsetDateTime now = OffsetDateTime.now();

        if (!released && !isManager && !"ended".equals(phase) && !registeredVirtual) {
            rejectReason = "当前赛题尚未开放";
        } else if (userId == null) {
            rejectReason = "需要登录后提交";
        } else if ("archived".equals(phase)) {
            rejectReason = "比赛已归档";
        } else if (isManager) {
            // 管理员只能产生 admin_test 验题提交，永不作为正式参赛成绩。
            canSubmit = true;
        } else if (registeredVirtual && virtualReg != null) {
            // 虚拟赛：按其个人时间窗
            OffsetDateTime vs = virtualReg.getVirtualStartAt();
            OffsetDateTime ve = virtualReg.getVirtualEndAt();
            if (vs != null && now.isBefore(vs)) {
                rejectReason = "虚拟赛尚未开始";
            } else if (ve != null && !now.isBefore(ve)) {
                rejectReason = "虚拟赛已结束";
            } else {
                canSubmit = true;
            }
        } else if ("waiting".equals(phase)) {
            rejectReason = "比赛尚未开始";
        } else if ("ended".equals(phase)) {
            rejectReason = "比赛已结束";
        } else if (!isManager && !registeredOfficial) {
            rejectReason = "请先进入比赛后再提交";
        } else {
            canSubmit = true;
        }

        OffsetDateTime twStart = contest.getStartAt();
        OffsetDateTime twEnd = contest.getEndAt();
        if (registeredVirtual && virtualReg != null) {
            twStart = virtualReg.getVirtualStartAt();
            twEnd = virtualReg.getVirtualEndAt();
        }

        return ContextPolicy.builder()
                .canSubmit(canSubmit)
                .rejectReason(rejectReason)
                .resultVisibility(resultVisibility)
                .resultVisibilityAfterAt(resultVisibilityAfterAt)
                .resultVisibilityAfter(resultVisibilityAfter)
                .canManageContext(isManager)
                .maxSubmissions(null)
                .scoreConsumer("leaderboard")
                .contestRunKind(isManager ? "admin_test" : registeredVirtual ? "virtual" : "official")
                .contestScoreEligible(!isManager)
                .contestScoringMode("OI".equalsIgnoreCase(contest.getFormat())
                        ? ContestCompetitiveConfig.oiScoring(contest)
                        : null)
                .problemDiscussionEnabled(ContestCompetitiveConfig.interactionEnabled(
                        contest, "problemDiscussionEnabled", false))
                // 赛后互看代码：正式参赛者 + 比赛已结束 + 开关开启 → 允许读取他人提交（含代码）
                .canViewCodeOthers(registeredOfficial && "ended".equals(phase)
                        && ContestCompetitiveConfig.interactionEnabled(contest, "showOthersCodeAfterEnd", false))
                .timeWindow(ContextPolicy.TimeWindow.builder()
                        .start(twStart == null ? null : twStart.toString())
                        .end(twEnd == null ? null : twEnd.toString())
                        .build())
                .build();
    }

    private ProblemNavigationView buildNavigation(String contestId, Integer problemId, List<ContextProblemEntity> refs) {
        int currentIndex = -1;
        for (int i = 0; i < refs.size(); i++) {
            if (Objects.equals(refs.get(i).getProblemId(), problemId)) {
                currentIndex = i;
                break;
            }
        }
        String prevId = currentIndex > 0 ? String.valueOf(refs.get(currentIndex - 1).getProblemId()) : null;
        String nextId = currentIndex >= 0 && currentIndex < refs.size() - 1 ? String.valueOf(refs.get(currentIndex + 1).getProblemId()) : null;
        return ProblemNavigationView.builder()
                .prevProblemId(prevId)
                .nextProblemId(nextId)
                .listHref("/contests/" + contestId + "?tab=problems")
                .total(refs.size())
                .currentIndex(currentIndex)
                .build();
    }

    private String resolveResultVisibility(ContestEntity contest) {
        Map<String, Object> competitive = contest.getCompetitiveConfig();
        String explicit = str(competitive == null ? null : competitive.get("resultVisibility"));
        if (explicit != null) {
            String normalized = explicit.toLowerCase(Locale.ROOT);
            if (RESULT_VISIBILITIES.contains(normalized)) return normalized;
        }
        String judgeReportMode = str(competitive == null ? null : competitive.get("judgeReportMode"));
        if ("batch".equalsIgnoreCase(judgeReportMode)) return "submitted";
        if ("OI".equalsIgnoreCase(contest.getFormat())) return "submitted";
        return "OI".equalsIgnoreCase(contest.getFormat()) ? "full" : "cases";
    }

    private boolean freezeHideOwnResult(ContestEntity contest) {
        Map<String, Object> competitive = contest.getCompetitiveConfig();
        if (competitive == null) return false;
        Object freezeRaw = competitive.get("freeze");
        if (!(freezeRaw instanceof Map<?, ?> freeze)) return false;
        boolean enabled = bool(freeze.get("enabled"));
        boolean hideOwnResult = bool(freeze.get("hideOwnResult"));
        return enabled && hideOwnResult;
    }

    /** @deprecated 统一使用 ContestAccess.derivePhase */

    private String str(Object raw) {
        if (raw == null) return null;
        String value = String.valueOf(raw).trim();
        return value.isEmpty() ? null : value;
    }

    private boolean bool(Object raw) {
        if (raw instanceof Boolean b) return b;
        if (raw == null) return false;
        return Boolean.parseBoolean(String.valueOf(raw));
    }

    private boolean currentCanManageAll(Long userId) {
        Object principal = SecurityContextHolder.getContext().getAuthentication() == null
                ? null
                : SecurityContextHolder.getContext().getAuthentication().getPrincipal();
        return principal instanceof AuthPrincipal me
                && Objects.equals(me.userId(), userId)
                && me.can(Capability.CONTEST_MANAGE_ALL);
    }

}
