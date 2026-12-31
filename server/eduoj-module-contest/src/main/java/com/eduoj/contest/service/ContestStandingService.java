package com.eduoj.contest.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.contest.dto.RollboardView;
import com.eduoj.contest.dto.StandingView;
import com.eduoj.contest.engine.StandingCsv;
import com.eduoj.contest.entity.ContestEntity;
import com.eduoj.contest.entity.ContestRegistrationEntity;
import com.eduoj.contest.entity.ContestStandingMetaEntity;
import com.eduoj.contest.entity.ContestStandingRowEntity;
import com.eduoj.contest.entity.ContextProblemEntity;
import com.eduoj.contest.mapper.ContestMapper;
import com.eduoj.contest.mapper.ContestRegistrationMapper;
import com.eduoj.contest.mapper.ContestStandingMetaMapper;
import com.eduoj.contest.mapper.ContestStandingRowMapper;
import com.eduoj.contest.mapper.ContextProblemMapper;
import com.eduoj.contest.cache.ContestStandingCache;
import com.eduoj.submission.entity.SubmissionEntity;
import com.eduoj.submission.mapper.SubmissionMapper;
import com.eduoj.user.entity.UserEntity;
import com.eduoj.user.mapper.UserMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

@Slf4j
@Service
@RequiredArgsConstructor
public class ContestStandingService {

    private final ContestMapper contestMapper;
    private final ContextProblemMapper contextProblemMapper;
    private final ContestRegistrationMapper contestRegistrationMapper;
    private final ContestStandingRowMapper standingRowMapper;
    private final ContestStandingMetaMapper standingMetaMapper;
    private final SubmissionMapper submissionMapper;
    private final UserMapper userMapper;
    private final ContestStandingCache contestStandingCache;
    private final ContestPermissionService contestPermissionService;
    private final ContestExamService contestExamService;
    private final org.springframework.jdbc.core.JdbcTemplate jdbcTemplate;

    @Transactional
    public StandingView getStandings(Long viewerId, boolean canManageAll, String contestId, boolean includeVirtual) {
        ContestEntity contest = mustContest(contestId);
        ContestAccessDecision decision = contestPermissionService.decide(viewerId, canManageAll, contest);
        contestPermissionService.requireContentRead(decision);
        boolean isManager = decision.manager();
        // 课程活动（origin=course）排行榜门禁由课程侧控制（standings 端点已 guardCourseRead(requireGradesPublished=true)）：
        // 成绩发布（graded）后学生可见。跳过考试资源门禁，否则学生被 403 拦在排行榜外；此处不做任何改动。
        if (!"course".equals(contest.getOrigin())) {
            boolean examMode = Boolean.TRUE.equals(contest.getExamMode());
            // 考试模式特化"封榜 = 不放榜"：封榜期间考生看不到榜单（防最后阶段抄榜）；解封后放行走 live（与正常比赛一致）。
            // 非考试模式保持原样（解封看 live / 封榜看冻结快照）。
            if (examMode && !isManager && ContestAccess.freezeActive(contest)) {
                throw new ApiException(ErrorCode.FORBIDDEN, "考试封榜期间不可查看榜单");
            }
            if (!examMode) {
                contestExamService.requireCandidateResourceAllowed(viewerId, canManageAll, contestId, "排行榜");
            }
        }
        if (!isManager && "waiting".equals(decision.phase())) {
            return StandingView.builder().frozen(false).format(contest.getFormat()).rows(List.of()).problemStats(List.of()).build();
        }

        boolean freezeActive = ContestAccess.freezeActive(contest);

        if (freezeActive && !isManager) {
            ContestStandingMetaEntity meta = standingMetaMapper.selectById(contestId);
            OffsetDateTime freezeAt = requirePersistedFreezeAt(meta);
            StandingView cachedFrozen = contestStandingCache.getFrozen(contestId, includeVirtual, freezeAt);
            if (cachedFrozen != null) {
                return personalizeFrozenSnapshot(cachedFrozen, viewerId);
            }
            StandingView rebuiltFrozen = buildFrozenBoard(contest, includeVirtual, freezeAt);
            contestStandingCache.putFrozen(contestId, includeVirtual, freezeAt, rebuiltFrozen);
            return personalizeFrozenSnapshot(rebuiltFrozen, viewerId);
        }

        // cache-aside: 缓存存的是未掩码(live)数据;按 manager/user 分 key
        StandingView cached = contestStandingCache.get(contestId, includeVirtual, isManager);
        if (cached != null) {
            return personalizeLiveBoard(cached, viewerId);
        }

        ensureMaterialized(contest);
        StandingView result = buildLiveBoard(contest, includeVirtual);

        contestStandingCache.put(contestId, includeVirtual, isManager, result);
        return personalizeLiveBoard(result, viewerId);
    }

    private StandingView personalizeLiveBoard(StandingView view, Long viewerId) {
        if (view == null) return null;
        if (viewerId != null && view.getRows() != null) {
            for (StandingView.StandingRowView row : view.getRows()) {
                row.setMe(viewerId.toString().equals(row.getUserId()));
            }
        }
        view.setMe(null); // me 字段由前端根据 userId 识别;不依赖服务端
        return view;
    }

    private StandingView personalizeFrozenSnapshot(StandingView view, Long viewerId) {
        StandingView result = personalizeLiveBoard(view, viewerId);
        if (result != null) result.setFrozen(true);
        return result;
    }

    private StandingView buildLiveBoard(ContestEntity contest, boolean includeVirtual) {
        String contestId = contest.getId();
        // includeVirtual=true：正式+虚拟统一混排——按赛制 comparator 统一排序、统一 rank 1..N；
        // includeVirtual=false：仅正式行。正式/虚拟成绩各自独立（物化/排名互不影响），混排只是展示视图。
        LambdaQueryWrapper<ContestStandingRowEntity> baseQuery = Wrappers.lambdaQuery(ContestStandingRowEntity.class)
                .eq(ContestStandingRowEntity::getContestId, contestId);
        List<ContestStandingRowEntity> rows = includeVirtual
                ? standingRowMapper.selectList(baseQuery)
                : standingRowMapper.selectList(baseQuery.clone().eq(ContestStandingRowEntity::getVirtual, false));
        boolean acm = isAcmFormat(contest.getFormat());
        List<ContextProblemEntity> problems = listProblems(contestId);
        if ("course".equals(contest.getOrigin()) && !acm) {
            // 撤题后物化成绩仍可能含旧单元格。先按当前放出的题单投影，再排名和统计。
            problems = problems.stream().filter(p -> Boolean.TRUE.equals(p.getReleased())).toList();
            var labels = problems.stream().map(ContextProblemEntity::getLabel).collect(Collectors.toSet());
            for (var row : rows) {
                if (row.getCellsJson() == null || labels.containsAll(row.getCellsJson().keySet())) continue;
                var cells = new LinkedHashMap<>(row.getCellsJson());
                cells.keySet().retainAll(labels);
                row.setCellsJson(cells);
                int total = 0;
                Long latest = null;
                for (Object value : cells.values()) {
                    if (!(value instanceof Map<?, ?> cell)) continue;
                    if (cell.get("score") instanceof Number score) total += score.intValue();
                    if (cell.get("scoreTimeMs") instanceof Number time) latest = laterTime(latest, time);
                }
                row.setTotalScore(total);
                row.setScoreTimeMs(latest);
            }
        }
        rows.sort(acm ? acmComparator() : oiComparator());
        // 混排后统一 rank 1..N（覆盖物化行的分组 rank_no，仅展示层）
        for (int i = 0; i < rows.size(); i++) {
            rows.get(i).setRankNo(i + 1);
        }
        // 一血只在正式行间标记（虚拟行不参与一血）；物化表 first 恒 false 且 rerank 的 markFirstBlood 不落库，
        // 此处读库后按正式行内存标记（与冻结榜 rankSnapshotRows 行为一致）
        markFirstBlood(rows.stream().filter(r -> !Boolean.TRUE.equals(r.getVirtual())).toList());
        Map<Long, UserEntity> users = loadUsers(rows.stream().map(ContestStandingRowEntity::getUserId).toList());
        List<StandingView.StandingRowView> views = new ArrayList<>();
        for (ContestStandingRowEntity row : rows) {
            UserEntity user = users.get(row.getUserId());
            Map<String, Object> cells = row.getCellsJson() == null ? new LinkedHashMap<>() : new LinkedHashMap<>(row.getCellsJson());
            views.add(StandingView.StandingRowView.builder()
                    .userId(String.valueOf(row.getUserId()))
                    .username(user == null ? null : user.getUsername())
                    .realName(user == null ? null : user.getRealName())
                    .handle(user == null ? null : user.getHandle())
                    .avatarText(user == null ? "?" : (user.getAvatarText() == null || user.getAvatarText().isBlank()
                            ? initialOf(user) : user.getAvatarText()))
                    .avatarUrl(user == null ? null : user.getAvatarUrl())
                    .className(user == null ? null : user.getClassName())
                    .virtual(Boolean.TRUE.equals(row.getVirtual()))
                    .rank(row.getRankNo())
                    .solved(row.getSolved())
                    .penalty(row.getPenalty())
                    .totalScore(row.getTotalScore())
                    .scoreTimeMs(row.getScoreTimeMs())
                    .cells(cells)
                    .me(false)
                    .build());
        }

        ContestStandingMetaEntity meta = standingMetaMapper.selectById(contestId);
        OffsetDateTime freezeAt = meta == null ? null : meta.getFreezeAt();
        return StandingView.builder()
                .frozen(ContestAccess.freezeActive(contest))
                .freezeAt(freezeAt == null ? null : freezeAt.toString())
                .updatedAt(meta == null || meta.getUpdatedAt() == null ? OffsetDateTime.now().toString() : meta.getUpdatedAt().toString())
                .format(contest.getFormat())
                .rows(views)
                .problemStats(buildProblemStats(problems, rows, users, contest.getStartAt()))
                .me(null)
                .build();
    }

    private StandingView buildFrozenBoard(ContestEntity contest, boolean includeVirtual, OffsetDateTime freezeAt) {
        return buildFrozenBoard(contest, includeVirtual, freezeAt, listSubmissionsForStanding(resolveStandingContextIds(contest)));
    }

    private StandingView buildFrozenBoard(ContestEntity contest, boolean includeVirtual, OffsetDateTime freezeAt,
                                          List<SubmissionEntity> submissions) {
        var byUser = submissions.stream().filter(s -> s.getUserId() != null)
                .collect(Collectors.groupingBy(SubmissionEntity::getUserId));
        Set<Long> officialUserIds = new HashSet<>();
        Set<Long> virtualUserIds = new HashSet<>();
        for (SubmissionEntity submission : submissions) {
            if (submission.getUserId() == null) continue;
            if ("official".equals(submission.getContestRunKind()) && isBeforeFreeze(submission, contest, freezeAt)) {
                officialUserIds.add(submission.getUserId());
            } else if (includeVirtual && "virtual".equals(submission.getContestRunKind())) {
                virtualUserIds.add(submission.getUserId());
            }
        }
        List<ContestStandingRowEntity> rows = new ArrayList<>();
        for (Long userId : officialUserIds) {
            ContestRegistrationEntity virtualReg = findRegistration(contest.getId(), userId, true);
            rows.add(calculateStandingRow(contest, userId, false, virtualReg, freezeAt, byUser.get(userId)));
        }
        for (Long userId : virtualUserIds) {
            ContestRegistrationEntity virtualReg = findRegistration(contest.getId(), userId, true);
            rows.add(calculateStandingRow(contest, userId, true, virtualReg, null, byUser.get(userId)));
        }
        rankSnapshotRows(rows, contest);
        Map<Long, UserEntity> users = loadUsers(rows.stream().map(ContestStandingRowEntity::getUserId).toList());
        List<StandingView.StandingRowView> views = new ArrayList<>();
        for (ContestStandingRowEntity row : rows) {
            UserEntity user = users.get(row.getUserId());
            Map<String, Object> cells = row.getCellsJson() == null ? new LinkedHashMap<>() : new LinkedHashMap<>(row.getCellsJson());
            views.add(StandingView.StandingRowView.builder()
                    .userId(String.valueOf(row.getUserId()))
                    .username(user == null ? null : user.getUsername())
                    .realName(user == null ? null : user.getRealName())
                    .handle(user == null ? null : user.getHandle())
                    .avatarText(user == null ? "?" : (user.getAvatarText() == null || user.getAvatarText().isBlank()
                            ? initialOf(user) : user.getAvatarText()))
                    .avatarUrl(user == null ? null : user.getAvatarUrl())
                    .className(user == null ? null : user.getClassName())
                    .virtual(Boolean.TRUE.equals(row.getVirtual()))
                    .rank(row.getRankNo())
                    .solved(row.getSolved())
                    .penalty(row.getPenalty())
                    .totalScore(row.getTotalScore())
                    .scoreTimeMs(row.getScoreTimeMs())
                    .cells(cells)
                    .me(false)
                    .build());
        }
        return StandingView.builder()
                .frozen(true)
                .freezeAt(freezeAt == null ? null : freezeAt.toString())
                .updatedAt(OffsetDateTime.now().toString())
                .format(contest.getFormat())
                .rows(views)
                .problemStats(buildProblemStats(listProblems(contest.getId()), rows, users, contest.getStartAt()))
                .me(null)
                .build();
    }

    @Transactional
    public void onSubmissionJudged(String submissionId, Long userId, Integer problemId,
                                   String contextType, String contextId,
                                   String verdict, Integer score,
                                   String submittedAt, boolean rejudge) {
        if (!"contest".equalsIgnoreCase(contextType) || contextId == null || contextId.isBlank()) return;
        if (userId == null || problemId == null) return;
        // T4: 行级重算 = DB 全行重放(listUserContestSubmissions)，以判题后已落库数据为准；
        // 事件已携带 verdict/score/submittedAt(透传保持签名)，但重算不依赖它们(避免异步读旧值依赖)。
        // selectById 仅作 contestScoreEligible 资格校验；提交记录不可读(异常时序)不静默丢弃：
        // 写 dirty 由调度器全量重放兜底(T6)，杜绝"榜单永久滞后且无重试"。
        SubmissionEntity submission = submissionMapper.selectById(submissionId);
        if (submission == null) {
            contestStandingCache.markDirty(contextId);
            return;
        }
        if (!Boolean.TRUE.equals(submission.getContestScoreEligible())) return;
        ContestEntity contest = lockContest(contextId);
        if (contest == null) return;
        try {
            // 重判或任意终态：对该用户整场重算（简单稳健；后续可优化为单题增量）
            recomputeUserTracks(contest, userId);
            rerank(contest.getId());
            touchMeta(contest.getId(), rejudge ? "rejudge" : "submit");
        } catch (RuntimeException ex) {
            // T5: DB 步骤失败必须抛出让 @Transactional 整体回滚(物化表保持旧状态)，
            // 并标记 dirty(Redis，不受 DB 回滚影响)由 T6 兜底全量重放自愈。
            contestStandingCache.markDirty(contextId);
            log.error("standing update failed contestId={} userId={} submissionId={}: {}",
                    contextId, userId, submissionId, ex.getMessage(), ex);
            throw ex;
        }
        // 封榜前的提交可能在封榜后才判完或重判，按原始提交时间刷新两种快照。
        ContestStandingMetaEntity meta = standingMetaMapper.selectById(contextId);
        OffsetDateTime cutoff = meta != null && Boolean.TRUE.equals(meta.getFrozen()) ? meta.getFreezeAt() : null;
        afterCommit(() -> {
            contestStandingCache.evictForSubmission(contextId);
            if (cutoff == null) return;
            if ("virtual".equals(submission.getContestRunKind())) {
                contestStandingCache.evictFrozenVariant(contextId, cutoff, true);
            } else if (isBeforeFreeze(submission, contest, cutoff)) {
                contestStandingCache.evictFrozen(contextId, cutoff);
            }
        });
    }

    private static void afterCommit(Runnable action) {
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            action.run();
            return;
        }
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override public void afterCommit() { action.run(); }
        });
    }

    /**
     * 课程作业/考试提交判完后的榜单重算入口（course 模块事件监听调用）。
     * 提交 contextType=homework/exam、contextId=assignmentId；此处按活动重算该用户正式行。
     */
    @Transactional
    public void recomputeUserForCourseActivity(String activityId, String assignmentId, Long userId) {
        if (userId == null || activityId == null || activityId.isBlank()) return;
        ContestEntity contest = lockContest(activityId);
        if (contest == null) return;
        try {
            List<String> contextIds = new java.util.ArrayList<>();
            contextIds.add(activityId);
            if (assignmentId != null && !assignmentId.isBlank()) contextIds.add(assignmentId);
            recomputeUserTrack(contest, userId, false, null, contextIds);
            rerank(contest.getId());
            touchMeta(contest.getId(), "submit");
        } catch (RuntimeException ex) {
            // 同 T5：失败回滚 + dirty 兜底
            contestStandingCache.markDirty(activityId);
            log.error("course activity standing update failed activityId={} userId={}: {}",
                    activityId, userId, ex.getMessage(), ex);
            throw ex;
        }
        var meta = standingMetaMapper.selectById(activityId);
        afterCommit(() -> {
            contestStandingCache.evictForSubmission(activityId);
            if (meta != null && Boolean.TRUE.equals(meta.getFrozen())) {
                contestStandingCache.evictFrozen(activityId, meta.getFreezeAt());
            }
        });
    }

    @Transactional
    public StandingView recomputeAll(Long operatorId, boolean canManageAll, String contestId) {
        ContestEntity contest = lockContest(contestId);
        ensureManage(operatorId, canManageAll, contest);
        recomputeLocked(contest);
        // 管理员读本事务重建的排行。提交后才失效缓存，此处不能读取或写入共享缓存。
        return personalizeLiveBoard(buildLiveBoard(contest, true), operatorId);
    }

    @Transactional
    public void prepareCourseGrades(String activityId) {
        ContestEntity contest = lockContest(activityId);
        if (!"course".equals(contest.getOrigin()) || "archived".equals(contest.getLifecycleStatus())) {
            throw ApiException.conflict("课程活动不可结算");
        }
        var ids = resolveStandingContextIds(contest);
        if (ids.size() != 2) throw ApiException.conflict("课程活动与任务的关联异常");
        var official = filterSubsForStanding(listSubmissionsForStanding(ids), false, null, contest);
        if (official.stream().anyMatch(s -> isPending(s.getVerdict()))) {
            throw ApiException.conflict("仍有提交正在判题，暂不能发布成绩");
        }
        recomputeLocked(contest);
    }

    @Transactional
    public void recomputeContest(ContestEntity contest) {
        recomputeLocked(lockContest(contest.getId()));
    }

    private void recomputeLocked(ContestEntity contest) {
        String contestId = contest.getId();
        ContestStandingMetaEntity standingMeta = standingMetaMapper.selectById(contestId);
        // 课程活动（origin=course）提交按 assignmentId 落库，全量重放需一并纳入，否则榜单丢数据
        List<String> contextIds = resolveStandingContextIds(contest);
        List<SubmissionEntity> subs = listSubmissionsForStanding(contextIds);
        Set<Long> userIds = new HashSet<>();
        for (SubmissionEntity sub : subs) {
            if (sub.getUserId() != null) userIds.add(sub.getUserId());
        }
        // 清掉旧行后重建
        standingRowMapper.delete(Wrappers.lambdaQuery(ContestStandingRowEntity.class)
                .eq(ContestStandingRowEntity::getContestId, contestId));
        for (Long userId : userIds) {
            recomputeUserTracks(contest, userId, contextIds);
        }
        rerank(contestId);
        touchMeta(contestId, "full-replay");
        // 全量重放:live 双方视图都刷；已有 frozen 快照按 freeze_at 失效后由普通用户按需重建。
        afterCommit(() -> {
            contestStandingCache.evictAll(contestId);
            if (standingMeta != null && Boolean.TRUE.equals(standingMeta.getFrozen())) {
                contestStandingCache.evictFrozen(contestId, standingMeta.getFreezeAt());
            }
        });
    }

    /**
     * 重新发起虚拟参赛后刷新该用户的虚拟榜行：
     * 新虚拟窗口会按 filterSubsForStanding 过滤掉上一轮窗口内的旧虚拟提交，若不刷新，榜上会残留上一次虚拟成绩。
     */
    @Transactional
    public void refreshVirtualTrack(String contestId, Long userId) {
        ContestEntity contest = contestMapper.selectById(contestId);
        if (contest == null || userId == null) return;
        ContestRegistrationEntity virtualReg = findRegistration(contestId, userId, true);
        if (virtualReg == null) return;
        recomputeUserTrack(contest, userId, true, virtualReg);
        rerank(contestId);
        contestStandingCache.markDirty(contestId);
        // 虚拟行变化不影响正式快照，仅失效含虚拟的冻结快照变体，保证封榜下也能看到最新虚拟行
        evictFrozenIncV(contestId);
    }

    /** 虚拟行变化（虚拟提交/重新虚拟）时失效含虚拟的冻结快照；正式快照（noV）保持封榜瞬间状态不动 */
    private void evictFrozenIncV(String contestId) {
        try {
            ContestStandingMetaEntity meta = standingMetaMapper.selectById(contestId);
            if (meta != null && Boolean.TRUE.equals(meta.getFrozen()) && meta.getFreezeAt() != null) {
                contestStandingCache.evictFrozenVariant(contestId, meta.getFreezeAt(), true);
            }
        } catch (Exception ex) {
            log.warn("evict frozen incV failed contestId={}: {}", contestId, ex.getMessage());
        }
    }

    private void ensureMaterialized(ContestEntity contest) {
        Long count = standingRowMapper.selectCount(Wrappers.lambdaQuery(ContestStandingRowEntity.class)
                .eq(ContestStandingRowEntity::getContestId, contest.getId()));
        if (count != null && count > 0) return;
        // 懒加载全量重放
        recomputeContest(contest);
    }

    private void recomputeUserTrack(ContestEntity contest, Long userId, boolean virtual, ContestRegistrationEntity virtualReg) {
        recomputeUserTrack(contest, userId, virtual, virtualReg, List.of(contest.getId()));
    }

    private void recomputeUserTrack(ContestEntity contest, Long userId, boolean virtual, ContestRegistrationEntity virtualReg,
                                    List<String> contextIds) {
        String contestId = contest.getId();
        List<ContextProblemEntity> problems = listProblems(contestId);
        List<SubmissionEntity> allSubs = listUserContestSubmissions(contextIds, userId);
        // 虚拟行只统计虚拟时间窗内的提交；正式行排除虚拟时间窗内的提交
        List<SubmissionEntity> subs = filterSubsForStanding(allSubs, virtual, virtualReg, contest);
        Map<String, Object> competitive = contest.getCompetitiveConfig() == null ? Map.of() : contest.getCompetitiveConfig();
        int penaltyMinutes = intOr(competitive.get("penaltyMinutes"), 20);
        boolean ceCountsPenalty = bool(competitive.get("ceCountsPenalty"));
        String oiScoring = ContestCompetitiveConfig.oiScoring(contest);
        boolean acm = isAcmFormat(contest.getFormat());

        Map<String, Object> cells = new LinkedHashMap<>();
        int solved = 0;
        int penalty = 0;
        int totalScore = 0;
        Long scoreTimeMs = null;

        OffsetDateTime startAt = contest.getStartAt();
        if (virtual && virtualReg != null && virtualReg.getVirtualStartAt() != null) {
            startAt = virtualReg.getVirtualStartAt();
        }

        for (ContextProblemEntity ref : problems) {
            Integer problemId = ref.getProblemId();
            String label = ref.getLabel();
            List<SubmissionEntity> problemSubs = subs.stream()
                    .filter(s -> Objects.equals(s.getProblemId(), problemId))
                    .sorted(Comparator.comparing(SubmissionEntity::getSubmittedAt, Comparator.nullsLast(Comparator.naturalOrder())))
                    .toList();

            Map<String, Object> cell;
            if (acm) {
                cell = computeAcmCell(problemSubs, startAt, penaltyMinutes, ceCountsPenalty);
                if ("ac".equals(cell.get("state"))) {
                    solved += 1;
                    penalty += ((Number) cell.getOrDefault("time", 0)).intValue()
                            + ((Number) cell.getOrDefault("wrong", 0)).intValue() * penaltyMinutes;
                    scoreTimeMs = laterTime(scoreTimeMs, (Number) cell.get("acTimeMs"));
                }
            } else {
                cell = computeOiCell(problemSubs, startAt, oiScoring, ref.getWeight(), ref.getScore());
                int score = ((Number) cell.getOrDefault("score", 0)).intValue();
                totalScore += score;
                if (cell.get("scoreTimeMs") instanceof Number n) {
                    long t = n.longValue();
                    if (scoreTimeMs == null || t > scoreTimeMs) scoreTimeMs = t;
                }
            }
            cells.put(label, cell);
        }

        // 单次 selectOne 同时用于"取行"与"判断 insert/update"（原实现连查两次同一行）
        ContestStandingRowEntity existed = standingRowMapper.selectOne(Wrappers.lambdaQuery(ContestStandingRowEntity.class)
                .eq(ContestStandingRowEntity::getContestId, contestId)
                .eq(ContestStandingRowEntity::getUserId, userId)
                .eq(ContestStandingRowEntity::getVirtual, virtual));
        ContestStandingRowEntity row = existed;
        if (row == null) {
            row = new ContestStandingRowEntity();
            row.setContestId(contestId);
            row.setUserId(userId);
            row.setVirtual(virtual);
        }
        row.setSolved(solved);
        row.setPenalty(penalty);
        row.setTotalScore(totalScore);
        row.setScoreTimeMs(scoreTimeMs);
        row.setCellsJson(cells);
        row.setUpdatedAt(OffsetDateTime.now());
        if (existed == null) {
            standingRowMapper.insert(row);
        } else {
            if (existed.getRankNo() != null) row.setRankNo(existed.getRankNo());
            standingRowMapper.update(row, Wrappers.lambdaQuery(ContestStandingRowEntity.class)
                    .eq(ContestStandingRowEntity::getContestId, contestId)
                    .eq(ContestStandingRowEntity::getUserId, userId)
                    .eq(ContestStandingRowEntity::getVirtual, virtual));
        }
    }

    private ContestStandingRowEntity calculateStandingRow(ContestEntity contest, Long userId, boolean virtual,
                                                           ContestRegistrationEntity virtualReg, OffsetDateTime cutoff,
                                                           List<SubmissionEntity> allSubs) {
        String contestId = contest.getId();
        List<ContextProblemEntity> problems = listProblems(contestId);
        List<SubmissionEntity> subs = filterSubsForStanding(allSubs, virtual, virtualReg, contest);
        // T10: 封榜快照语义（业界标准）——榜单格仅由封榜前提交计算；
        //   封榜后的提交对榜单零影响（已 AC 保持 AC、已有分数保持分数），不存在 pend 格。
        Map<String, Object> competitive = contest.getCompetitiveConfig() == null ? Map.of() : contest.getCompetitiveConfig();
        int penaltyMinutes = intOr(competitive.get("penaltyMinutes"), 20);
        boolean ceCountsPenalty = bool(competitive.get("ceCountsPenalty"));
        String oiScoring = ContestCompetitiveConfig.oiScoring(contest);
        boolean acm = isAcmFormat(contest.getFormat());
        Map<String, Object> cells = new LinkedHashMap<>();
        int solved = 0;
        int penalty = 0;
        int totalScore = 0;
        Long scoreTimeMs = null;
        OffsetDateTime startAt = virtual && virtualReg != null && virtualReg.getVirtualStartAt() != null
                ? virtualReg.getVirtualStartAt() : contest.getStartAt();
        for (ContextProblemEntity ref : problems) {
            List<SubmissionEntity> problemSubs = subs.stream()
                    .filter(submission -> Objects.equals(submission.getProblemId(), ref.getProblemId()))
                    .sorted(Comparator.comparing(SubmissionEntity::getSubmittedAt, Comparator.nullsLast(Comparator.naturalOrder())))
                    .toList();
            // 封榜快照语义（业界标准）：仅用封榜前提交计算格子（submittedAt 为 null 视为封榜前）。
            // 封榜后的提交对榜单零影响——已 AC 保持 AC、已有分数保持分数，不存在 pend 格。
            List<SubmissionEntity> beforeSubs = cutoff == null ? problemSubs
                    : problemSubs.stream()
                            .filter(s -> s.getSubmittedAt() == null || s.getSubmittedAt().isBefore(cutoff))
                            .toList();
            Map<String, Object> cell;
            if (acm) {
                cell = computeAcmCell(beforeSubs, startAt, penaltyMinutes, ceCountsPenalty);
                if ("ac".equals(cell.get("state"))) {
                    solved += 1;
                    penalty += ((Number) cell.getOrDefault("time", 0)).intValue()
                            + ((Number) cell.getOrDefault("wrong", 0)).intValue() * penaltyMinutes;
                    scoreTimeMs = laterTime(scoreTimeMs, (Number) cell.get("acTimeMs"));
                }
            } else {
                cell = computeOiCell(beforeSubs, startAt, oiScoring, ref.getWeight(), ref.getScore());
                totalScore += ((Number) cell.getOrDefault("score", 0)).intValue();
                if (cell.get("scoreTimeMs") instanceof Number value) {
                    long time = value.longValue();
                    if (scoreTimeMs == null || time > scoreTimeMs) scoreTimeMs = time;
                }
            }
            cells.put(ref.getLabel(), cell);
        }
        ContestStandingRowEntity row = new ContestStandingRowEntity();
        row.setContestId(contestId);
        row.setUserId(userId);
        row.setVirtual(virtual);
        row.setSolved(solved);
        row.setPenalty(penalty);
        row.setTotalScore(totalScore);
        row.setScoreTimeMs(scoreTimeMs);
        row.setCellsJson(cells);
        row.setUpdatedAt(OffsetDateTime.now());
        return row;
    }

    private Map<String, Object> computeAcmCell(List<SubmissionEntity> subs, OffsetDateTime startAt,
                                              int penaltyMinutes, boolean ceCountsPenalty) {
        int wrong = 0;
        for (SubmissionEntity sub : subs) {
            String v = sub.getVerdict() == null ? "" : sub.getVerdict().toUpperCase(Locale.ROOT);
            if (isPending(v)) continue;
            if ("CE".equals(v) && !ceCountsPenalty) continue;
            if ("AC".equals(v)) {
                int minutes = minutesFromStart(startAt, sub.getSubmittedAt());
                Map<String, Object> cell = new LinkedHashMap<>();
                cell.put("state", "ac");
                cell.put("time", minutes);
                cell.put("wrong", wrong);
                cell.put("first", false);
                // acTimeMs 供服务端行排序（scoreTimeMs）使用；submissionId 属内部判题标识，不下发
                cell.put("acTimeMs", elapsedMillis(startAt, sub.getSubmittedAt()));
                return cell;
            }
            // 非 AC 计错误
            if (!"CE".equals(v) || ceCountsPenalty) {
                wrong += 1;
            }
        }
        int tries = wrong;
        long pending = subs.stream().filter(s -> isPending(s.getVerdict())).count();
        // 判题中提交（未 AC）：格子显示"待出结果"（对齐 OI 与 CF/ICPC pending 占位语义），
        // 不显示历史 WA 计数——pending 提交结果未知，可能改变该题最终状态。
        if (pending > 0) {
            return Map.of("state", "pend", "pendingCount", pending);
        }
        if (tries == 0) {
            return Map.of("state", "empty");
        }
        Map<String, Object> cell = new LinkedHashMap<>();
        cell.put("state", "wa");
        cell.put("tries", tries);
        return cell;
    }

    private Map<String, Object> computeOiCell(List<SubmissionEntity> subs, OffsetDateTime startAt,
                                              String oiScoring, Integer weight, Integer problemScore) {
        List<SubmissionEntity> judged = subs.stream()
                .filter(s -> !isPending(s.getVerdict()))
                .sorted(Comparator.comparing(SubmissionEntity::getSubmittedAt, Comparator.nullsLast(Comparator.naturalOrder())))
                .toList();
        if (judged.isEmpty()) {
            long pending = subs.stream().filter(s -> isPending(s.getVerdict())).count();
            if (pending > 0) return Map.of("state", "pend", "hiddenCount", pending, "score", 0);
            return Map.of("state", "empty", "score", 0);
        }
        SubmissionEntity chosen;
        if ("last_submission".equalsIgnoreCase(oiScoring)) {
            chosen = judged.get(judged.size() - 1);
        } else {
            chosen = judged.stream()
                    .max(Comparator
                            .comparing((SubmissionEntity s) -> s.getScore() == null ? 0 : s.getScore())
                            .thenComparing((SubmissionEntity s) -> s.getSubmittedAt(), Comparator.nullsLast(Comparator.<OffsetDateTime>naturalOrder().reversed())))
                    .orElse(judged.get(0));
        }
        int raw = chosen.getScore() == null ? 0 : chosen.getScore();
        int weighted = OiScore.weighted(raw, weight);
        long scoreTimeMs = 0L;
        if (startAt != null && chosen.getSubmittedAt() != null) {
            scoreTimeMs = Duration.between(startAt, chosen.getSubmittedAt()).toMillis();
            if (scoreTimeMs < 0) scoreTimeMs = 0;
        }
        Map<String, Object> cell = new LinkedHashMap<>();
        cell.put("state", "score");
        cell.put("score", weighted);
        cell.put("fullScore", OiScore.fullScore(problemScore, weight));
        // scoreTimeMs 供服务端行排序使用；rawScore/weight/countedSubmissionId 属内部判题信息，不下发
        cell.put("scoreTimeMs", scoreTimeMs);
        cell.put("time", minutesFromStart(startAt, chosen.getSubmittedAt()));
        return cell;
    }

    private void rerank(String contestId) {
        ContestEntity contest = contestMapper.selectById(contestId);
        boolean acm = contest == null || isAcmFormat(contest.getFormat());
        List<ContestStandingRowEntity> rows = standingRowMapper.selectList(Wrappers.lambdaQuery(ContestStandingRowEntity.class)
                .eq(ContestStandingRowEntity::getContestId, contestId));
        // 正式与虚拟分开排名
        for (boolean virtual : List.of(false, true)) {
            List<ContestStandingRowEntity> group = rows.stream()
                    .filter(r -> Boolean.TRUE.equals(r.getVirtual()) == virtual)
                    .sorted(acm ? acmComparator() : oiComparator())
                    .toList();
            // first blood for ACM
            if (acm) {
                markFirstBlood(group);
            }
            int rank = 1;
            for (ContestStandingRowEntity row : group) {
                row.setRankNo(rank++);
            }
            // T8: 逐行 update 改 CASE-WHEN 批量更新(一次 SQL)，消除千人赛 N 条 update 写放大
            batchUpdateRankNo(contestId, virtual, group);
        }
    }

    /** CASE-WHEN 批量更新 rank_no（按主键 contest_id+user_id+virtual 定位）；超大榜分片防 SQL 超参上限 */
    private void batchUpdateRankNo(String contestId, boolean virtual, List<ContestStandingRowEntity> group) {
        if (group == null || group.isEmpty()) return;
        final int slice = 2000; // 每批 2000 行 → 4001 个参数，远低于 PG 参数上限
        for (int from = 0; from < group.size(); from += slice) {
            List<ContestStandingRowEntity> part = group.subList(from, Math.min(from + slice, group.size()));
            StringBuilder sql = new StringBuilder("UPDATE contest_standing_rows SET rank_no = CASE ");
            for (ContestStandingRowEntity row : part) {
                sql.append("WHEN user_id = ? THEN ? ");
            }
            sql.append("ELSE rank_no END WHERE contest_id = ? AND \"virtual\" = ?");
            Object[] args = new Object[part.size() * 2 + 2];
            int i = 0;
            for (ContestStandingRowEntity row : part) {
                args[i++] = row.getUserId();
                args[i++] = row.getRankNo();
            }
            args[i++] = contestId;
            args[i] = virtual;
            jdbcTemplate.update(sql.toString(), args);
        }
    }

    private void rankSnapshotRows(List<ContestStandingRowEntity> rows, ContestEntity contest) {
        // 快照混排：正式+虚拟统一排序（与 live 榜 buildLiveBoard 一致），统一 rank 1..N
        boolean acm = isAcmFormat(contest.getFormat());
        rows.sort(acm ? acmComparator() : oiComparator());
        // 一血只在正式行间标记（虚拟行不参与一血）
        if (acm) {
            markFirstBlood(rows.stream().filter(r -> !Boolean.TRUE.equals(r.getVirtual())).toList());
        }
        int rank = 1;
        for (ContestStandingRowEntity row : rows) {
            row.setRankNo(rank++);
        }
    }

    private Comparator<ContestStandingRowEntity> acmComparator() {
        return Comparator
                .comparing((ContestStandingRowEntity r) -> r.getSolved() == null ? 0 : r.getSolved()).reversed()
                .thenComparing(r -> r.getPenalty() == null ? 0 : r.getPenalty())
                .thenComparing(r -> r.getScoreTimeMs() == null ? Long.MAX_VALUE : r.getScoreTimeMs())
                .thenComparing(r -> r.getUserId() == null ? 0L : r.getUserId());
    }

    private Comparator<ContestStandingRowEntity> oiComparator() {
        return Comparator
                .comparing((ContestStandingRowEntity r) -> r.getTotalScore() == null ? 0 : r.getTotalScore()).reversed()
                .thenComparing(r -> r.getScoreTimeMs() == null ? Long.MAX_VALUE : r.getScoreTimeMs())
                .thenComparing(r -> r.getUserId() == null ? 0L : r.getUserId());
    }

    private record FirstAc(long elapsed, long userId) implements Comparable<FirstAc> {
        @Override public int compareTo(FirstAc other) {
            int order = Long.compare(elapsed, other.elapsed);
            return order != 0 ? order : Long.compare(userId, other.userId);
        }
    }

    private static long acMillis(Map<String, Object> cell) {
        if (cell.get("acTimeMs") instanceof Number n) return n.longValue();
        return cell.get("time") instanceof Number n ? n.longValue() * 60_000L : Long.MAX_VALUE;
    }

    private void markFirstBlood(List<ContestStandingRowEntity> rankedRows) {
        Map<String, FirstAc> best = new HashMap<>();
        for (ContestStandingRowEntity row : rankedRows) {
            Map<String, Object> cells = row.getCellsJson();
            if (cells == null) continue;
            for (Map.Entry<String, Object> e : cells.entrySet()) {
                if (!(e.getValue() instanceof Map<?, ?> raw)) continue;
                Map<String, Object> cell = castMap(raw);
                if (!"ac".equals(String.valueOf(cell.get("state")))) continue;
                best.merge(e.getKey(), new FirstAc(acMillis(cell), row.getUserId()),
                        (a, b) -> a.compareTo(b) <= 0 ? a : b);
            }
        }
        for (ContestStandingRowEntity row : rankedRows) {
            Map<String, Object> cells = row.getCellsJson();
            if (cells == null) continue;
            boolean changed = false;
            Map<String, Object> next = new LinkedHashMap<>();
            for (Map.Entry<String, Object> e : cells.entrySet()) {
                if (!(e.getValue() instanceof Map<?, ?> raw)) {
                    next.put(e.getKey(), e.getValue());
                    continue;
                }
                Map<String, Object> cell = new LinkedHashMap<>(castMap(raw));
                boolean first = "ac".equals(String.valueOf(cell.get("state")))
                        && best.get(e.getKey()).userId() == row.getUserId();
                if (!Objects.equals(cell.get("first"), first)) {
                    cell.put("first", first);
                    changed = true;
                }
                next.put(e.getKey(), cell);
            }
            if (changed) {
                row.setCellsJson(next);
            }
        }
    }

    private List<StandingView.ProblemStatView> buildProblemStats(List<ContextProblemEntity> problems,
                                                                 List<ContestStandingRowEntity> rows,
                                                                 Map<Long, UserEntity> users,
                                                                 OffsetDateTime startAt) {
        List<StandingView.ProblemStatView> stats = new ArrayList<>();
        for (ContextProblemEntity ref : problems) {
            String label = ref.getLabel();
            int solvedCount = 0;
            int attemptCount = 0;
            StandingView.FirstBlood fb = null;
            int bestTime = Integer.MAX_VALUE;
            String bestUserId = null;
            String bestUserName = null;
            for (ContestStandingRowEntity row : rows) {
                if (Boolean.TRUE.equals(row.getVirtual())) continue;
                Map<String, Object> cells = row.getCellsJson();
                if (cells == null || !(cells.get(label) instanceof Map<?, ?> raw)) continue;
                Map<String, Object> cell = castMap(raw);
                String state = String.valueOf(cell.get("state"));
                if ("empty".equals(state)) continue;
                attemptCount += 1;
                if (StandingView.passed(cell)) {
                    solvedCount += 1;
                    if ("ac".equals(state) && Boolean.TRUE.equals(cell.get("first"))) {
                        bestTime = ((Number) cell.getOrDefault("time", Integer.MAX_VALUE)).intValue();
                        bestUserId = String.valueOf(row.getUserId());
                    }
                }
            }
            if (bestUserId != null) {
                // P2-1（docs/19）：复用调用方已批量加载的 users map，消除每题一次 selectById 的 N+1
                UserEntity u = users == null ? null : users.get(Long.parseLong(bestUserId));
                bestUserName = u == null ? bestUserId : displayName(u);
                fb = StandingView.FirstBlood.builder()
                        .userId(bestUserId)
                        .userName(bestUserName)
                        .timeMinutes(bestTime == Integer.MAX_VALUE ? null : bestTime)
                        .build();
            }
            stats.add(StandingView.ProblemStatView.builder()
                    .label(label)
                    .problemId(ref.getProblemId() == null ? null : "P" + ref.getProblemId())
                    .solvedCount(solvedCount)
                    .attemptCount(attemptCount)
                    .firstBlood(fb)
                    .build());
        }
        return stats;
    }

    private OffsetDateTime requirePersistedFreezeAt(ContestStandingMetaEntity meta) {
        if (meta == null || !Boolean.TRUE.equals(meta.getFrozen()) || meta.getFreezeAt() == null) {
            throw ApiException.conflict("封榜状态缺少持久化 freeze_at");
        }
        return meta.getFreezeAt();
    }

    private void touchMeta(String contestId, String note) {
        ContestStandingMetaEntity meta = standingMetaMapper.selectById(contestId);
        if (meta == null) {
            meta = new ContestStandingMetaEntity();
            meta.setContestId(contestId);
            meta.setFrozen(false);
            meta.setUpdatedAt(OffsetDateTime.now());
            meta.setRecomputeNote(note);
            standingMetaMapper.insert(meta);
        } else {
            meta.setUpdatedAt(OffsetDateTime.now());
            meta.setRecomputeNote(note);
            standingMetaMapper.updateById(meta);
        }
    }

    /** @deprecated SSE 已移除;榜单改为 30s 轮询 + 缓存失效 */
    private void notifyStandingsUpdated(String contestId, String reason) {
        // no-op;前端轮询 + 缓存兜底
    }

    /** 比赛删除时清空该比赛全部榜单缓存（live + 冻结快照），由 ContestService.delete 调用 */
    public void evictContestCache(String contestId) {
        contestStandingCache.evictContest(contestId);
    }

    @Transactional
    public void markFrozen(String contestId, boolean frozen) {
        if (frozen) {
            throw new IllegalArgumentException("封榜必须提供持久化 freeze_at");
        }
        markFrozen(contestId, frozen, null);
    }

    @Transactional
    public void markFrozen(String contestId, boolean frozen, OffsetDateTime requestedFreezeAt) {
        if (frozen && requestedFreezeAt == null) {
            throw new IllegalArgumentException("封榜必须提供持久化 freeze_at");
        }
        lockContest(contestId);
        ContestStandingMetaEntity meta = standingMetaMapper.selectById(contestId);
        OffsetDateTime previousFreezeAt = meta == null ? null : meta.getFreezeAt();
        boolean newlyFrozen = frozen && (meta == null || !Boolean.TRUE.equals(meta.getFrozen()));
        if (meta == null) {
            meta = new ContestStandingMetaEntity();
            meta.setContestId(contestId);
            meta.setFrozen(frozen);
            meta.setFreezeAt(frozen ? requestedFreezeAt : null);
            meta.setUpdatedAt(OffsetDateTime.now());
            standingMetaMapper.insert(meta);
        } else {
            meta.setFrozen(frozen);
            if (frozen && newlyFrozen) {
                meta.setFreezeAt(requestedFreezeAt);
            }
            if (!frozen) {
                meta.setFreezeAt(null);
            }
            meta.setUpdatedAt(OffsetDateTime.now());
            standingMetaMapper.updateById(meta);
        }
        // 事务回滚时保留旧快照。持锁构建，提交成功后才发布快照和失效 live 缓存。
        OffsetDateTime freezeAt = meta.getFreezeAt();
        if (newlyFrozen && freezeAt != null) {
            try {
                ContestEntity contest = contestMapper.selectById(contestId);
                StandingView board = buildFrozenBoard(contest, false, freezeAt);
                afterCommit(() -> contestStandingCache.putFrozen(contestId, false, freezeAt, board));
            } catch (Exception ex) {
                log.warn("frozen board pre-warm failed contestId={}: {}", contestId, ex.getMessage());
            }
        }
        afterCommit(() -> {
            if (!frozen) contestStandingCache.evictFrozen(contestId, previousFreezeAt);
            contestStandingCache.evictAll(contestId);
        });
    }

    /**
     * 滚榜数据（ACM 赛后）：返回封榜时刻榜单 + 封榜后提交聚合（选手 × 题目，按提交时间升序）。
     * 校验：仅管理员、比赛已结束、ACM 赛制、已封榜。
     */
    public RollboardView getRollboard(Long viewerId, boolean canManageAll, String contestId) {
        ContestEntity contest = mustContest(contestId);
        ensureManage(viewerId, canManageAll, contest);
        if ("course".equals(contest.getOrigin())) {
            throw ApiException.conflict("课程活动不支持滚榜");
        }
        if (!isAcmFormat(contest.getFormat())) {
            throw ApiException.conflict("仅 ACM 赛制支持滚榜");
        }
        if (!"ended".equals(ContestAccess.derivePhase(contest))) {
            throw ApiException.conflict("比赛结束后才可滚榜");
        }
        ContestStandingMetaEntity meta = standingMetaMapper.selectById(contestId);
        if (meta == null || !Boolean.TRUE.equals(meta.getFrozen()) || meta.getFreezeAt() == null) {
            throw ApiException.conflict("该比赛未封榜，无法滚榜");
        }
        OffsetDateTime freezeAt = meta.getFreezeAt();

        // 使用同一次提交查询构造起始榜和揭晓数据，避免缓存与重判后的提交不一致。
        List<SubmissionEntity> official = filterSubsForStanding(listSubmissionsForStanding(List.of(contestId)),
                false, null, contest);
        if (official.stream().anyMatch(s -> isPending(s.getVerdict()))) {
            throw ApiException.conflict("仍有正式提交正在判题，请判题结束后再滚榜");
        }
        StandingView frozen = buildFrozenBoard(contest, false, freezeAt, official);
        // 构建 rows 的 userId -> cells 索引，用于确定每个选手每题封榜前状态
        Map<String, Map<String, Object>> frozenCellsByUser = new HashMap<>();
        if (frozen.getRows() != null) {
            for (StandingView.StandingRowView row : frozen.getRows()) {
                frozenCellsByUser.put(row.getUserId(), row.getCells() == null ? new LinkedHashMap<>() : row.getCells());
            }
        }
        List<ContextProblemEntity> problems = listProblems(contestId);
        Map<Integer, String> labelByProblemId = new HashMap<>();
        for (ContextProblemEntity p : problems) {
            labelByProblemId.put(p.getProblemId(), p.getLabel());
        }

        // 2) 封榜后提交：official 且 submittedAt >= freezeAt（排除虚拟/免计分）
        Map<String, Map<Integer, List<SubmissionEntity>>> byUserProblem = new LinkedHashMap<>();
        for (SubmissionEntity sub : official) {
            if (sub.getUserId() == null || sub.getProblemId() == null) continue;
            if (!"official".equals(sub.getContestRunKind())) continue;
            OffsetDateTime t = sub.getSubmittedAt();
            if (t == null || t.isBefore(freezeAt)) continue;
            byUserProblem.computeIfAbsent(String.valueOf(sub.getUserId()), k -> new LinkedHashMap<>())
                    .computeIfAbsent(sub.getProblemId(), k -> new ArrayList<>())
                    .add(sub);
        }

        Map<String, Object> competitive = contest.getCompetitiveConfig() == null ? Map.of() : contest.getCompetitiveConfig();
        int penaltyMinutes = intOr(competitive.get("penaltyMinutes"), 20);
        boolean ceCountsPenalty = bool(competitive.get("ceCountsPenalty"));
        OffsetDateTime startAt = contest.getStartAt();

        List<RollboardView.RevealGroupView> reveals = new ArrayList<>();
        Set<Long> userIds = new HashSet<>();
        for (Map.Entry<String, Map<Integer, List<SubmissionEntity>>> userEntry : byUserProblem.entrySet()) {
            String userIdStr = userEntry.getKey();
            Map<String, Object> frozenCells = frozenCellsByUser.get(userIdStr);
            for (Map.Entry<Integer, List<SubmissionEntity>> probEntry : userEntry.getValue().entrySet()) {
                String label = labelByProblemId.get(probEntry.getKey());
                if (label == null) continue;
                // 该题封榜前是否已 AC：已 AC 则封榜后提交不影响计分，不需要揭示
                Object frozenCellRaw = frozenCells == null ? null : frozenCells.get(label);
                Map<String, Object> frozenCell = castCell(frozenCellRaw);
                if ("ac".equals(String.valueOf(frozenCell.get("state")))) continue;
                int frozenWrong = "wa".equals(String.valueOf(frozenCell.get("state")))
                        ? intOr(frozenCell.get("tries"), 0) : 0;

                List<SubmissionEntity> subs = probEntry.getValue().stream()
                        .sorted(Comparator.comparing(SubmissionEntity::getSubmittedAt,
                                Comparator.nullsLast(Comparator.naturalOrder())))
                        .toList();
                List<RollboardView.RevealSubmissionView> revealSubs = new ArrayList<>();
                for (SubmissionEntity s : subs) {
                    revealSubs.add(RollboardView.RevealSubmissionView.builder()
                            .submissionId(s.getId())
                            .verdict(s.getVerdict())
                            .submitMinutes(minutesFromStart(startAt, s.getSubmittedAt()))
                            .submitTimeMs(elapsedMillis(startAt, s.getSubmittedAt()))
                            .build());
                }
                if (revealSubs.isEmpty()) continue;
                reveals.add(RollboardView.RevealGroupView.builder()
                        .userId(userIdStr)
                        .problemLabel(label)
                        .frozenWrong(frozenWrong)
                        .submissions(revealSubs)
                        .build());
                userIds.add(Long.parseLong(userIdStr));
            }
        }

        // 3) 用户信息（用户名/昵称展示）
        Map<Long, UserEntity> users = loadUsers(new ArrayList<>(userIds));
        for (RollboardView.RevealGroupView g : reveals) {
            UserEntity u = users.get(Long.parseLong(g.getUserId()));
            if (u != null) {
                g.setUsername(u.getUsername());
                g.setRealName(u.getRealName());
                g.setHandle(u.getHandle());
            }
        }

        // 4) 一血标记：仅当该题封榜前无人 AC 时，最早 AC 的封榜后提交才是一血；
        //    封榜前已有人 AC（冻结榜已标 first）的题，封榜后提交即使 AC 也不是一血。
        Set<String> frozenFirstLabels = new HashSet<>();
        if (frozen.getRows() != null) {
            for (StandingView.StandingRowView row : frozen.getRows()) {
                if (row.getCells() == null) continue;
                for (Map.Entry<String, Object> e : row.getCells().entrySet()) {
                    Map<String, Object> cell = castCell(e.getValue());
                    if ("ac".equals(String.valueOf(cell.get("state"))) && Boolean.TRUE.equals(cell.get("first"))) {
                        frozenFirstLabels.add(e.getKey());
                    }
                }
            }
        }
        markRevealFirstBlood(reveals, frozenFirstLabels);

        // 5) 补充「封榜前无提交、封榜后有提交」的用户为空行（初始 solved=0，排末尾），
        //    否则前端无法定位到这些用户的揭示目标
        List<StandingView.StandingRowView> finalRows = new ArrayList<>(frozen.getRows() == null ? List.of() : frozen.getRows());
        Set<String> presentIds = finalRows.stream()
                .map(StandingView.StandingRowView::getUserId)
                .collect(Collectors.toSet());
        int nextRank = finalRows.size() + 1;
        for (RollboardView.RevealGroupView g : reveals) {
            if (presentIds.contains(g.getUserId())) continue;
            presentIds.add(g.getUserId());
            UserEntity u = users.get(Long.parseLong(g.getUserId()));
            Map<String, Object> cells = new LinkedHashMap<>();
            for (ContextProblemEntity p : problems) {
                cells.put(p.getLabel(), Map.of("state", "empty"));
            }
            finalRows.add(StandingView.StandingRowView.builder()
                    .userId(g.getUserId())
                    .username(g.getUsername())
                    .realName(g.getRealName())
                    .handle(g.getHandle())
                    .avatarText(u == null ? "?" : (u.getAvatarText() == null || u.getAvatarText().isBlank()
                            ? initialOf(u) : u.getAvatarText()))
                    .virtual(false)
                    .rank(nextRank++)
                    .solved(0)
                    .penalty(0)
                    .totalScore(0)
                    .scoreTimeMs(null)
                    .cells(cells)
                    .me(false)
                    .build());
        }

        finalRows.sort(Comparator.comparing(StandingView.StandingRowView::getSolved).reversed()
                .thenComparing(StandingView.StandingRowView::getPenalty)
                .thenComparing(StandingView.StandingRowView::getScoreTimeMs, Comparator.nullsLast(Comparator.naturalOrder()))
                .thenComparingLong(row -> Long.parseLong(row.getUserId())));
        for (int i = 0; i < finalRows.size(); i++) finalRows.get(i).setRank(i + 1);
        return RollboardView.builder()
                .freezeAt(freezeAt.toString())
                .startAt(startAt == null ? null : startAt.toString())
                .format(contest.getFormat())
                .penaltyMinutes(penaltyMinutes)
                .ceCountsPenalty(ceCountsPenalty)
                .rows(finalRows)
                .reveals(reveals)
                .build();
    }

    /**
     * 滚榜一血：按题目聚合，找出封榜后最早 AC 的提交，标记其所属 reveal group。
     * 仅对封榜前无人 AC 的题生效（frozenFirstLabels 之外的题）；封榜前已有一血的题不再标记。
     */
    private static void markRevealFirstBlood(List<RollboardView.RevealGroupView> reveals, Set<String> frozenFirstLabels) {
        Map<String, FirstAc> best = new HashMap<>();
        for (var group : reveals) {
            String label = group.getProblemLabel();
            if (frozenFirstLabels.contains(label)) continue;
            for (var sub : group.getSubmissions()) {
                if (!isAcVerdict(sub.getVerdict())) continue;
                long ms = sub.getSubmitTimeMs() == null ? sub.getSubmitMinutes() * 60_000L : sub.getSubmitTimeMs();
                best.merge(label, new FirstAc(ms, Long.parseLong(group.getUserId())),
                        (a, b) -> a.compareTo(b) <= 0 ? a : b);
                break;
            }
        }
        for (var group : reveals) {
            FirstAc first = best.get(group.getProblemLabel());
            group.setFirstBlood(first != null && first.userId() == Long.parseLong(group.getUserId()));
        }
    }

    private static boolean isAcVerdict(String verdict) {
        return verdict != null && "AC".equalsIgnoreCase(verdict.trim());
    }

    private static Map<String, Object> castCell(Object raw) {
        if (!(raw instanceof Map<?, ?> m)) return Map.of();
        return castMap(m);
    }

    private void recomputeUserTracks(ContestEntity contest, Long userId) {
        ContestRegistrationEntity officialReg = findRegistration(contest.getId(), userId, false);
        ContestRegistrationEntity virtualReg = findRegistration(contest.getId(), userId, true);
        if (officialReg != null) {
            recomputeUserTrack(contest, userId, false, virtualReg);
        }
        if (virtualReg != null) {
            recomputeUserTrack(contest, userId, true, virtualReg);
        }
        // 无报名但有提交：按正式行处理（免报名自动进入）
        if (officialReg == null && virtualReg == null) {
            recomputeUserTrack(contest, userId, false, null);
        }
    }

    /** 带上下文集合的重算（课程活动全量重放：contextIds = [activityId, ...assignmentIds]） */
    private void recomputeUserTracks(ContestEntity contest, Long userId, List<String> contextIds) {
        ContestRegistrationEntity officialReg = findRegistration(contest.getId(), userId, false);
        ContestRegistrationEntity virtualReg = findRegistration(contest.getId(), userId, true);
        if (officialReg != null) {
            recomputeUserTrack(contest, userId, false, virtualReg, contextIds);
        }
        if (virtualReg != null) {
            recomputeUserTrack(contest, userId, true, virtualReg, contextIds);
        }
        // 无报名但有提交：按正式行处理（免报名自动进入）
        if (officialReg == null && virtualReg == null) {
            recomputeUserTrack(contest, userId, false, null, contextIds);
        }
    }

    /**
     * 榜单上下文集合：普通比赛=[contestId]；课程活动=[activityId]+assignments 表中所有 assignmentId
     * （作业/考试提交以 contextType=homework/exam + contextId=assignmentId 落库）。
     */
    private List<String> resolveStandingContextIds(ContestEntity contest) {
        List<String> ids = new ArrayList<>();
        ids.add(contest.getId());
        if ("course".equals(contest.getOrigin())) {
            ids.addAll(jdbcTemplate.queryForList(
                    "SELECT id::text FROM assignments WHERE activity_id = ?", String.class, contest.getId()));
        }
        return ids;
    }

    /** 榜单提交查询：比赛(contest+活动id) 或 作业/考试(homework/exam+assignmentId) 都计入 */
    private List<SubmissionEntity> listSubmissionsForStanding(List<String> contextIds) {
        if (contextIds == null || contextIds.isEmpty()) return List.of();
        // 榜单聚合只用状态/时间字段，投影排除 code/testcase_results 等大字段
        return submissionMapper.selectList(Wrappers.lambdaQuery(SubmissionEntity.class)
                .select(SubmissionEntity::getId, SubmissionEntity::getUserId, SubmissionEntity::getProblemId,
                SubmissionEntity::getContestRunKind, SubmissionEntity::getContestScoreEligible,
                SubmissionEntity::getRejudgeRunKind, SubmissionEntity::getVerdict, SubmissionEntity::getScore,
                SubmissionEntity::getLate, SubmissionEntity::getSubmittedAt)
                .and(q -> SubmissionMapper.matchActivity(q, contextIds))
                .eq(SubmissionEntity::getContestScoreEligible, true));
    }

    private ContestRegistrationEntity findRegistration(String contestId, Long userId, boolean virtual) {
        if (userId == null || contestId == null) return null;
        return contestRegistrationMapper.selectOne(Wrappers.lambdaQuery(ContestRegistrationEntity.class)
                .eq(ContestRegistrationEntity::getContestId, contestId)
                .eq(ContestRegistrationEntity::getUserId, userId)
                .eq(ContestRegistrationEntity::getVirtual, virtual));
    }

    private List<SubmissionEntity> filterSubsForStanding(List<SubmissionEntity> all,
                                                         boolean virtualTrack,
                                                         ContestRegistrationEntity virtualReg,
                                                         ContestEntity contest) {
        if (all == null || all.isEmpty()) return List.of();
        OffsetDateTime vs = virtualReg == null ? null : virtualReg.getVirtualStartAt();
        OffsetDateTime ve = virtualReg == null ? null : virtualReg.getVirtualEndAt();
        return all.stream().filter(sub -> {
            OffsetDateTime t = sub.getSubmittedAt();
            boolean inVirtualWindow = vs != null && ve != null && t != null
                    && !t.isBefore(vs) && t.isBefore(ve);
            if (virtualTrack) {
                if (!"virtual".equals(sub.getContestRunKind())) return false;
                // 虚拟榜：仅时间窗内提交
                if (vs == null || ve == null) return true;
                return inVirtualWindow;
            }
            if (!"official".equals(sub.getContestRunKind())) return false;
            // 正式榜：排除虚拟时间窗内提交，避免污染正式成绩
            if (vs != null && ve != null && t != null && inVirtualWindow) return false;
            return inOfficialWindow(contest, t);
        }).toList();
    }

    private boolean isVirtualOnly(String contestId, Long userId) {
        ContestRegistrationEntity official = findRegistration(contestId, userId, false);
        if (official != null) return false;
        return findRegistration(contestId, userId, true) != null;
    }

    private List<ContextProblemEntity> listProblems(String contestId) {
        return contextProblemMapper.selectList(Wrappers.lambdaQuery(ContextProblemEntity.class)
                .eq(ContextProblemEntity::getContextType, "contest")
                .eq(ContextProblemEntity::getContextId, contestId)
                .orderByAsc(ContextProblemEntity::getLabel));
    }

    private boolean isBeforeFreeze(SubmissionEntity submission, ContestEntity contest, OffsetDateTime freezeAt) {
        OffsetDateTime submittedAt = submission.getSubmittedAt();
        return submittedAt != null && freezeAt != null && submittedAt.isBefore(freezeAt)
                && inOfficialWindow(contest, submittedAt);
    }

    private static boolean inOfficialWindow(ContestEntity contest, OffsetDateTime submittedAt) {
        if (submittedAt == null) return false;
        // 作业受理时已按 assignment 校验开放时间和补交资格，旧活动的默认比赛窗口可能与之不同。
        if ("course".equals(contest.getOrigin()) && !Boolean.TRUE.equals(contest.getExamMode())) return true;
        return (contest.getStartAt() == null || !submittedAt.isBefore(contest.getStartAt()))
                && (contest.getEndAt() == null || submittedAt.isBefore(contest.getEndAt()));
    }

    private List<SubmissionEntity> listUserContestSubmissions(List<String> contextIds, Long userId) {
        // 投影排除 code/testcase_results 等大字段（同 listSubmissionsForStanding）
        return submissionMapper.selectList(Wrappers.lambdaQuery(SubmissionEntity.class)
                .select(SubmissionEntity::getId, SubmissionEntity::getUserId, SubmissionEntity::getProblemId,
                SubmissionEntity::getContestRunKind, SubmissionEntity::getContestScoreEligible,
                SubmissionEntity::getRejudgeRunKind, SubmissionEntity::getVerdict, SubmissionEntity::getScore,
                SubmissionEntity::getLate, SubmissionEntity::getSubmittedAt)
                .and(q -> SubmissionMapper.matchActivity(q, contextIds))
                .eq(SubmissionEntity::getContestScoreEligible, true)
                .eq(SubmissionEntity::getUserId, userId)
                .orderByAsc(SubmissionEntity::getSubmittedAt));
    }

    private Map<Long, UserEntity> loadUsers(List<Long> ids) {
        if (ids == null || ids.isEmpty()) return Map.of();
        return userMapper.selectBatchIds(ids).stream()
                .filter(Objects::nonNull)
                .collect(Collectors.toMap(UserEntity::getId, u -> u, (a, b) -> a));
    }


    public String exportCsv(Long operatorId, boolean canManageAll, String contestId, boolean includeVirtual) {
        ContestEntity contest = mustContest(contestId);
        ensureExport(operatorId, canManageAll, contest);
        StandingView board = getStandings(operatorId, canManageAll, contestId, includeVirtual);
        return StandingCsv.format(board);
    }

    /** 若启用赛末自动封榜且到达时间，则封榜并消耗该次自动策略（幂等）。 */
    @Transactional
    public boolean ensureAutoFreeze(ContestEntity contest) {
        if (contest == null) return false;
        boolean freezeActive = ContestAccess.freezeActive(contest);
        if (!ContestAccess.freezePolicyEnabled(contest)) {
            ensureFrozenSnapshot(contest, freezeActive);
            return freezeActive;
        }
        int minutes = ContestAccess.freezeMinutes(contest);
        if (minutes <= 0 || contest.getEndAt() == null) {
            ensureFrozenSnapshot(contest, freezeActive);
            return freezeActive;
        }
        OffsetDateTime now = OffsetDateTime.now();
        if (!now.isBefore(contest.getEndAt())) {
            ContestAccess.putFreezeConfig(contest, Map.of("enabled", false));
            contestMapper.updateById(contest);
            ensureFrozenSnapshot(contest, freezeActive);
            return freezeActive;
        }
        OffsetDateTime freezeAt = contest.getEndAt().minusMinutes(minutes);
        if (now.isBefore(freezeAt)) {
            ensureFrozenSnapshot(contest, freezeActive);
            return freezeActive;
        }
        Map<String, Object> freezePatch = new LinkedHashMap<>();
        freezePatch.put("active", true);
        freezePatch.put("enabled", false);
        freezePatch.put("autoTriggeredAt", now.toString());
        ContestAccess.putFreezeConfig(contest, freezePatch);
        contestMapper.updateById(contest);
        if (freezeActive) {
            // 已由管理员手动封榜时，只消费自动策略，不覆盖快照或清空榜单缓存。
            ensureFrozenSnapshot(contest, true);
        } else {
            markFrozen(contest.getId(), true, freezeAt);
        }
        return true;
    }

    private void ensureFrozenSnapshot(ContestEntity contest, boolean freezeActive) {
        if (!freezeActive) return;
        ContestStandingMetaEntity meta = standingMetaMapper.selectById(contest.getId());
        if (meta == null || !Boolean.TRUE.equals(meta.getFrozen()) || meta.getFreezeAt() == null) {
            throw new IllegalStateException("封榜状态缺少持久化 freeze_at，拒绝推导新的榜单截断时间");
        }
    }

    private static boolean isScoreFormat(String format) {
        return "OI".equalsIgnoreCase(format);
    }

    private static boolean isAcmFormat(String format) {
        return !isScoreFormat(format);
    }

    private ContestEntity mustContest(String id) {
        ContestEntity contest = contestMapper.selectById(id);
        if (contest == null) throw ApiException.notFound("比赛不存在");
        return contest;
    }

    private ContestEntity lockContest(String contestId) {
        String lockedId = contestMapper.lockById(contestId);
        if (lockedId == null) throw ApiException.notFound("比赛不存在");
        ContestEntity contest = contestMapper.selectById(contestId);
        if (contest == null) throw ApiException.notFound("比赛不存在");
        return contest;
    }

    private static Long laterTime(Long current, Number candidate) {
        if (candidate == null) return current;
        long value = candidate.longValue();
        return current == null || value > current ? value : current;
    }

    private static long elapsedMillis(OffsetDateTime startAt, OffsetDateTime eventAt) {
        if (startAt == null || eventAt == null) return 0L;
        return Math.max(0L, Duration.between(startAt, eventAt).toMillis());
    }


    private void ensureManage(Long userId, boolean canManageAll, ContestEntity contest) {
        ContestAccess.ensureManage(userId, canManageAll, contest);
    }

    private void ensureExport(Long userId, boolean canManageAll, ContestEntity contest) {
        ContestAccess.ensureManage(userId, canManageAll, contest);
    }

    private static boolean isPending(String verdict) {
        if (verdict == null || verdict.isBlank()) return true;
        String v = verdict.toUpperCase(Locale.ROOT);
        return "PENDING".equals(v) || "JUDGING".equals(v) || "QUEUED".equals(v) || "RUNNING".equals(v);
    }

    private static int minutesFromStart(OffsetDateTime startAt, OffsetDateTime at) {
        if (startAt == null || at == null) return 0;
        long minutes = Duration.between(startAt, at).toMinutes();
        return (int) Math.max(0, minutes);
    }

    private static String displayName(UserEntity u) {
        if (u.getRealName() != null && !u.getRealName().isBlank()) return u.getRealName();
        if (u.getHandle() != null && !u.getHandle().isBlank()) return u.getHandle();
        return u.getUsername();
    }

    private static String initialOf(UserEntity u) {
        String name = displayName(u);
        return name == null || name.isBlank() ? "?" : name.substring(0, 1);
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> castMap(Map<?, ?> raw) {
        Map<String, Object> map = new LinkedHashMap<>();
        for (Map.Entry<?, ?> e : raw.entrySet()) {
            if (e.getKey() != null) map.put(String.valueOf(e.getKey()), e.getValue());
        }
        return map;
    }

    private static int intOr(Object raw, int def) {
        if (raw instanceof Number n) return n.intValue();
        if (raw == null) return def;
        try { return Integer.parseInt(String.valueOf(raw)); } catch (Exception e) { return def; }
    }

    private static boolean bool(Object raw) {
        if (raw instanceof Boolean b) return b;
        if (raw == null) return false;
        return Boolean.parseBoolean(String.valueOf(raw));
    }

    private static String str(Object raw, String def) {
        if (raw == null) return def;
        String v = String.valueOf(raw).trim();
        return v.isEmpty() ? def : v;
    }
}
