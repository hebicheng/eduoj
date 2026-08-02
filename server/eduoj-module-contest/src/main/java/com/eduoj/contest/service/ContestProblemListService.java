package com.eduoj.contest.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.eduoj.common.error.ApiException;
import com.eduoj.contest.dto.ContestProblemListItemView;
import com.eduoj.contest.entity.ContestEntity;
import com.eduoj.contest.entity.ContextProblemEntity;
import com.eduoj.contest.mapper.ContestMapper;
import com.eduoj.contest.mapper.ContestStandingMetaMapper;
import com.eduoj.contest.mapper.ContextProblemMapper;
import com.eduoj.problem.entity.ProblemEntity;
import com.eduoj.problem.mapper.ProblemMapper;
import com.eduoj.submission.entity.SubmissionEntity;
import com.eduoj.submission.mapper.SubmissionMapper;
import lombok.RequiredArgsConstructor;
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
        List<SubmissionEntity> submissions = submissionMapper.selectList(Wrappers.lambdaQuery(SubmissionEntity.class)
                .eq(SubmissionEntity::getContextType, "contest").eq(SubmissionEntity::getContextId, contestId)
                .eq(SubmissionEntity::getContestRunKind, "official")
                .eq(SubmissionEntity::getContestScoreEligible, true)
                .and(query -> query.eq(SubmissionEntity::getRejudgeRunKind, "submit").or().isNull(SubmissionEntity::getRejudgeRunKind)));
        OffsetDateTime freezeAt = visibleFreezeAt(contest, decision);
        List<SubmissionEntity> publicRows = freezeAt == null ? submissions : submissions.stream()
                .filter(row -> isBefore(row, freezeAt))
                .toList();
        List<SubmissionEntity> personalSubmissions = userId == null ? List.of() : submissionMapper.selectList(
                Wrappers.lambdaQuery(SubmissionEntity.class)
                        .eq(SubmissionEntity::getContextType, "contest")
                        .eq(SubmissionEntity::getContextId, contestId)
                        .eq(SubmissionEntity::getUserId, userId)
                        .eq(!decision.manager(), SubmissionEntity::getContestRunKind, "official")
                        .eq(!decision.manager(), SubmissionEntity::getContestScoreEligible, true)
                        .and(query -> query.eq(SubmissionEntity::getRejudgeRunKind, "submit")
                                .or().isNull(SubmissionEntity::getRejudgeRunKind)));
        boolean hideOwnResults = freezeAt != null && ContestAccess.hideOwnResult(contest)
                && !decision.manager() && !decision.virtualParticipant();
        Map<Integer, List<SubmissionEntity>> publicByProblem = publicRows.stream().collect(Collectors.groupingBy(SubmissionEntity::getProblemId));
        Map<Integer, List<SubmissionEntity>> personalByProblem = personalSubmissions.stream().collect(Collectors.groupingBy(SubmissionEntity::getProblemId));
        List<ContestProblemListItemView> result = refs.stream().filter(ref -> decision.manager() || Boolean.TRUE.equals(ref.getReleased()) || "ended".equals(decision.phase()))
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
                .title(problem == null ? null : problem.getTitle()).aliasTitle(ref.getAliasTitle()).difficulty(problem == null ? null : problem.getDifficulty())
                .released(Boolean.TRUE.equals(ref.getReleased())).score(ref.getScore()).weight(ref.getWeight())
                .submissionCount(rows.size()).attemptedUserCount(attemptedUsers.size()).acceptedUserCount(acceptedUsers.size())
                .acceptedRate(attemptedUsers.isEmpty() ? 0 : Math.round(acceptedUsers.size() * 100f / attemptedUsers.size()))
                .firstAcceptedAt(first == null ? null : first.getSubmittedAt().toString()).firstAcceptedUserId(first == null || first.getUserId() == null ? null : String.valueOf(first.getUserId()))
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
                .label(item.label()).problemId(item.problemId()).title(item.title()).aliasTitle(item.aliasTitle()).difficulty(item.difficulty())
                .released(item.released()).score(item.score()).weight(item.weight())
                .submissionCount(0).attemptedUserCount(0).acceptedUserCount(0).acceptedRate(0)
                .firstAcceptedAt(null).firstAcceptedUserId(null)
                .myStatus(item.myStatus()).mySubmissionCount(item.mySubmissionCount()).myBestScore(item.myBestScore())
                .myLastVerdict(item.myLastVerdict()).mySolvedAt(item.mySolvedAt()).myHasHiddenSubmission(item.myHasHiddenSubmission())
                .build();
    }

    private boolean isBefore(SubmissionEntity row, OffsetDateTime cutoff) {
        return row.getSubmittedAt() != null && row.getSubmittedAt().isBefore(cutoff);
    }
    private boolean accepted(SubmissionEntity row) { return "AC".equals(row.getVerdict()) || (row.getScore() != null && row.getScore() >= 100); }
}
