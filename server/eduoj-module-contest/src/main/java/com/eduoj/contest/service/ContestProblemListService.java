package com.eduoj.contest.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.eduoj.common.error.ApiException;
import com.eduoj.contest.dto.ContestProblemListItemView;
import com.eduoj.contest.engine.CourseActivityAccess;
import com.eduoj.contest.entity.ContestEntity;
import com.eduoj.contest.entity.ContestRegistrationEntity;
import com.eduoj.contest.entity.ContextProblemEntity;
import com.eduoj.contest.mapper.ContestMapper;
import com.eduoj.contest.mapper.ContestStandingMetaMapper;
import com.eduoj.contest.mapper.ContextProblemMapper;
import com.eduoj.problem.entity.ProblemEntity;
import com.eduoj.problem.mapper.ProblemMapper;
import com.eduoj.submission.entity.SubmissionEntity;
import com.eduoj.submission.mapper.SubmissionMapper;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;

import java.time.OffsetDateTime;
import java.util.*;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class ContestProblemListService {
    private final ContestMapper contestMapper;
    private final ContextProblemMapper contextProblemMapper;
    private final ProblemMapper problemMapper;
    private final SubmissionMapper submissionMapper;
    private final ContestPermissionService contestPermissionService;
    private final ContestStandingMetaMapper standingMetaMapper;
    private final ObjectProvider<CourseActivityAccess> courseActivityAccessProvider;

    public List<ContestProblemListItemView> list(Long userId, boolean canManageAll, String contestId) {
        ContestEntity contest = contestMapper.selectById(contestId);
        if (contest == null) throw ApiException.notFound("比赛不存在");
        ContestAccessDecision decision = contestPermissionService.decide(userId, canManageAll, contest);
        contestPermissionService.requireContentRead(decision);
        if (!decision.manager() && "waiting".equals(decision.phase())) return List.of();
        List<ContextProblemEntity> refs = contextProblemMapper.selectList(Wrappers.lambdaQuery(ContextProblemEntity.class)
                .eq(ContextProblemEntity::getContextType, "contest").eq(ContextProblemEntity::getContextId, contestId)
                .orderByAsc(ContextProblemEntity::getLabel));
        List<Integer> ids = refs.stream().map(ContextProblemEntity::getProblemId).filter(Objects::nonNull).toList();
        Map<Integer, ProblemEntity> problems = ids.isEmpty() ? Map.of() : problemMapper.selectBatchIds(ids).stream()
                .collect(Collectors.toMap(ProblemEntity::getId, item -> item));
        // 课程活动（origin=course）的提交落库为 homework/exam + assignmentId，
        // 需先解析 assignmentId 再按课程提交归集，否则查不到做题状态（比赛提交为 contest + contestId）
        boolean courseOrigin = "course".equals(contest.getOrigin());
        Long assignmentId = null;
        if (courseOrigin) {
            CourseActivityAccess access = courseActivityAccessProvider.getIfAvailable();
            if (access != null) assignmentId = access.resolveAssignmentId(contestId);
            if (assignmentId == null) return List.of(); // 课程活动但无对应作业：无题目状态可查（安全默认）
        }
        LambdaQueryWrapper<SubmissionEntity> subQuery = new LambdaQueryWrapper<>();
        if (courseOrigin) {
            // context_id 列为 varchar，assignmentId 需转字符串（否则 PG: character varying = bigint）
            subQuery.and(w -> w.eq(SubmissionEntity::getContextType, "homework")
                            .or().eq(SubmissionEntity::getContextType, "exam"))
                    .eq(SubmissionEntity::getContextId, String.valueOf(assignmentId));
        } else {
            subQuery.eq(SubmissionEntity::getContextType, "contest")
                    .eq(SubmissionEntity::getContextId, contestId);
        }
        subQuery.eq(SubmissionEntity::getContestRunKind, "official")
                .eq(SubmissionEntity::getContestScoreEligible, true)
                .and(query -> query.eq(SubmissionEntity::getRejudgeRunKind, "submit")
                        .or().isNull(SubmissionEntity::getRejudgeRunKind));
        List<SubmissionEntity> submissions = submissionMapper.selectList(subQuery);
        OffsetDateTime freezeAt = visibleFreezeAt(contest, decision);
        List<SubmissionEntity> publicRows = freezeAt == null ? submissions : submissions.stream()
                .filter(row -> isBefore(row, freezeAt))
                .toList();
        // 虚拟参赛者个人状态按虚拟提交统计（虚拟赛个人刷题，独立于正式成绩）；
        // 并按当前虚拟窗口过滤——重复虚拟（窗口重置）后旧窗口的 virtual 提交不残留。
        // 非虚拟参赛者保持 official 口径；考试/课程考试禁止虚拟（virtualParticipant 恒 false）→ 不受影响。
        String personalRunKind = decision.virtualParticipant() ? "virtual" : "official";
        boolean manager = decision.manager();
        ContestRegistrationEntity virtualReg = decision.virtualRegistration();
        OffsetDateTime virtualStart = virtualReg == null ? null : virtualReg.getVirtualStartAt();
        OffsetDateTime virtualEnd = virtualReg == null ? null : virtualReg.getVirtualEndAt();
        List<SubmissionEntity> personalSubmissions = userId == null ? List.of() : submissionMapper.selectList(
                Wrappers.lambdaQuery(SubmissionEntity.class)
                        .eq(SubmissionEntity::getUserId, userId)
                        .eq(!manager, SubmissionEntity::getContestRunKind, personalRunKind)
                        .eq(!manager, SubmissionEntity::getContestScoreEligible, true)
                        // 虚拟窗口过滤用带 condition 的链式方法（condition=false 时不生成 SQL）；
                        // 不能放空 and 块，否则 virtualReg==null（非虚拟参赛者）时生成 AND () 语法错误 → 题单 500
                        .ge(virtualStart != null, SubmissionEntity::getSubmittedAt, virtualStart)
                        .lt(virtualEnd != null, SubmissionEntity::getSubmittedAt, virtualEnd)
                        .and(query -> query.eq(SubmissionEntity::getRejudgeRunKind, "submit")
                                .or().isNull(SubmissionEntity::getRejudgeRunKind))
                        .and(query -> {
                            if (courseOrigin) {
                                query.eq(SubmissionEntity::getContextType, "homework")
                                        .or().eq(SubmissionEntity::getContextType, "exam");
                            } else {
                                query.eq(SubmissionEntity::getContextType, "contest");
                            }
                        })
                        .eq(SubmissionEntity::getContextId, courseOrigin ? String.valueOf(assignmentId) : contestId));
        boolean hideOwnResults = freezeAt != null && ContestAccess.hideOwnResult(contest)
                && !decision.manager() && !decision.virtualParticipant();
        Map<Integer, List<SubmissionEntity>> publicByProblem = publicRows.stream().collect(Collectors.groupingBy(SubmissionEntity::getProblemId));
        Map<Integer, List<SubmissionEntity>> personalByProblem = personalSubmissions.stream().collect(Collectors.groupingBy(SubmissionEntity::getProblemId));
        // 题目可见性：管理全见；否则仅已放出的题。历史数据可能全部未 release（未走 publish），
        // 对齐 toViews 的兼容逻辑——非草稿且非"部分放出"时对学生可见，避免"配置了题但列表空白"。
        boolean selectiveRelease = refs.stream().anyMatch(ref -> Boolean.TRUE.equals(ref.getReleased()))
                && refs.stream().anyMatch(ref -> !Boolean.TRUE.equals(ref.getReleased()));
        String lifecycle = contest.getLifecycleStatus();
        boolean publishedLifecycle = lifecycle != null && !"waiting".equals(lifecycle) && !"archived".equals(lifecycle);
        List<ContestProblemListItemView> result = refs.stream()
                .filter(ref -> decision.manager()
                        || Boolean.TRUE.equals(ref.getReleased())
                        || (publishedLifecycle && !selectiveRelease)
                        || "ended".equals(decision.phase()))
                .map(ref -> view(ref, problems.get(ref.getProblemId()),
                        publicByProblem.getOrDefault(ref.getProblemId(), List.of()),
                        personalByProblem.getOrDefault(ref.getProblemId(), List.of()),
                        userId, hideOwnResults, freezeAt)).toList();
        if (!Boolean.TRUE.equals(contest.getExamMode()) || decision.manager()) return result;
        return result.stream().map(this::withoutPublicStatistics).toList();
    }

    private ContestProblemListItemView view(ContextProblemEntity ref, ProblemEntity problem,
                                            List<SubmissionEntity> publicRows, List<SubmissionEntity> personalRows,
                                            Long userId, boolean hideOwnResults, OffsetDateTime freezeAt) {
        List<SubmissionEntity> rows = publicRows;
        Set<Long> attemptedUsers = rows.stream().map(SubmissionEntity::getUserId).filter(Objects::nonNull).collect(Collectors.toSet());
        Set<Long> acceptedUsers = rows.stream().filter(this::accepted).map(SubmissionEntity::getUserId).filter(Objects::nonNull).collect(Collectors.toSet());
        List<SubmissionEntity> visibleMine = userId == null ? List.of() : rows.stream().filter(row -> Objects.equals(userId, row.getUserId())).toList();
        boolean myHasHiddenSubmission = hideOwnResults && personalRows.stream()
                .anyMatch(row -> !isBefore(row, freezeAt));
        List<SubmissionEntity> mine = hideOwnResults ? visibleMine : personalRows;
        SubmissionEntity first = rows.stream().filter(this::accepted).filter(row -> row.getSubmittedAt() != null)
                .min(Comparator.comparing(SubmissionEntity::getSubmittedAt)).orElse(null);
        SubmissionEntity last = mine.stream().filter(row -> row.getSubmittedAt() != null)
                .max(Comparator.comparing(SubmissionEntity::getSubmittedAt)).orElse(null);
        Integer best = mine.stream().map(SubmissionEntity::getScore).filter(Objects::nonNull).max(Integer::compareTo).orElse(null);
        boolean solved = mine.stream().anyMatch(this::accepted);
        boolean partial = !solved && best != null && best > 0;
        return ContestProblemListItemView.builder()
                .label(ref.getLabel()).problemId(problem == null ? String.valueOf(ref.getProblemId()) : "P" + problem.getId())
                .title(problem == null ? null : problem.getTitle()).aliasTitle(ref.getAliasTitle())
                .released(Boolean.TRUE.equals(ref.getReleased())).score(ref.getScore()).weight(ref.getWeight())
                .submissionCount(rows.size()).attemptedUserCount(attemptedUsers.size()).acceptedUserCount(acceptedUsers.size())
                .acceptedRate(attemptedUsers.isEmpty() ? 0 : Math.round(acceptedUsers.size() * 100f / attemptedUsers.size()))
                .firstAcceptedAt(first == null ? null : first.getSubmittedAt().toString())
                .myStatus(solved ? "accepted" : partial ? "partial" : mine.isEmpty() && myHasHiddenSubmission ? "submitted" : mine.isEmpty() ? "not_started" : "tried")
                .mySubmissionCount(mine.size()).myBestScore(best).myLastVerdict(last == null ? null : last.getVerdict())
                .mySolvedAt(mine.stream().filter(this::accepted).map(SubmissionEntity::getSubmittedAt).filter(Objects::nonNull).min(Comparator.naturalOrder()).map(Object::toString).orElse(null))
                .myHasHiddenSubmission(myHasHiddenSubmission).build();
    }

    private OffsetDateTime visibleFreezeAt(ContestEntity contest, ContestAccessDecision decision) {
        if (decision.manager() || !ContestAccess.freezeActive(contest)) return null;
        var meta = standingMetaMapper.selectById(contest.getId());
        if (meta != null && meta.getFreezeAt() != null) return meta.getFreezeAt();
        throw ApiException.conflict("封榜状态缺少持久化 freeze_at");
    }

    private ContestProblemListItemView withoutPublicStatistics(ContestProblemListItemView item) {
        return ContestProblemListItemView.builder()
                .label(item.label()).problemId(item.problemId()).title(item.title()).aliasTitle(item.aliasTitle())
                .released(item.released()).score(item.score()).weight(item.weight())
                .submissionCount(0).attemptedUserCount(0).acceptedUserCount(0).acceptedRate(0)
                .firstAcceptedAt(null)
                .myStatus(item.myStatus()).mySubmissionCount(item.mySubmissionCount()).myBestScore(item.myBestScore())
                .myLastVerdict(item.myLastVerdict()).mySolvedAt(item.mySolvedAt()).myHasHiddenSubmission(item.myHasHiddenSubmission())
                .build();
    }

    private boolean isBefore(SubmissionEntity row, OffsetDateTime cutoff) {
        return row.getSubmittedAt() != null && row.getSubmittedAt().isBefore(cutoff);
    }
    private boolean accepted(SubmissionEntity row) { return "AC".equals(row.getVerdict()) || (row.getScore() != null && row.getScore() >= 100); }
}
