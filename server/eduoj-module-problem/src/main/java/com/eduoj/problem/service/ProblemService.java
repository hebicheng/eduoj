package com.eduoj.problem.service;

import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.common.security.Capability;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.common.security.ProblemContextView;
import com.eduoj.common.security.ProblemNavigationView;
import com.eduoj.common.security.ProblemSolveContextResult;
import com.eduoj.judge.service.JudgerClient;
import com.eduoj.common.security.ContextPolicy;
import com.eduoj.problem.dto.ProblemBankProgressView;
import com.eduoj.problem.dto.ProblemListResult;
import com.eduoj.problem.dto.ProblemSolveEnvelope;
import com.eduoj.problem.dto.ProblemView;
import com.eduoj.problem.entity.DraftEntity;
import com.eduoj.problem.entity.ProblemEntity;
import com.eduoj.problem.mapper.DraftMapper;
import com.eduoj.problem.mapper.ProblemMapper;
import com.eduoj.problem.mapper.UserProblemStateMapper;
import com.eduoj.problem.service.DraftService;
import com.eduoj.problem.service.PublicContextResolver;
import com.eduoj.problem.service.ProblemSolveContextResolver;
import com.eduoj.user.entity.UserEntity;
import com.eduoj.user.mapper.UserMapper;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.io.IOException;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.OffsetDateTime;
import java.util.*;
import java.util.stream.Collectors;

/**
 * 题目服务(01 §5/§6)。P1 覆盖:题库列表(筛选/搜索)、详情、随机、CRUD、发布/下架/审核。
 * 版本化、审批流、个人化状态(solved/tried,依赖 02 提交)后续里程碑补。
 * 测试数据（testcase）用独立的 TestcaseService 管理（V4，01 §4.3）。
 */
@Service
public class ProblemService {

    private final ProblemMapper problemMapper;
    /** 处理测试数据绑定 / 解绑。@Lazy 打破与 TestcaseService 的循环 */
    private final TestcaseService testcaseBinder;
    private final JudgerClient judgerClient;
    /** 用户题目状态只读查询（P1 临时查 submissions 表） */
    private final UserProblemStateMapper userProblemStateMapper;
    /** 上下文权限解析器 */
    private final ProblemSolveContextResolver contextResolver;
    /** 草稿存储(V15, FR-P0232) */
    private final DraftService draftService;
    private final UserMapper userMapper;
    private final ContestProblemScoreSyncService contestProblemScoreSyncService;
    private final TagService tagService;
    private final com.eduoj.infra.notification.service.NotificationService notificationService;
    private final com.eduoj.favorite.service.FavoriteService favoriteService;

    public ProblemService(ProblemMapper problemMapper, @Lazy TestcaseService testcaseBinder,
                          JudgerClient judgerClient, UserProblemStateMapper userProblemStateMapper,
                          ProblemSolveContextResolver contextResolver,
                          DraftService draftService,
                          UserMapper userMapper,
                          ContestProblemScoreSyncService contestProblemScoreSyncService,
                          TagService tagService,
                          com.eduoj.infra.notification.service.NotificationService notificationService,
                          com.eduoj.favorite.service.FavoriteService favoriteService,
                          org.springframework.jdbc.core.JdbcTemplate jdbcTemplate) {
        this.problemMapper = problemMapper;
        this.testcaseBinder = testcaseBinder;
        this.judgerClient = judgerClient;
        this.userProblemStateMapper = userProblemStateMapper;
        this.contextResolver = contextResolver;
        this.draftService = draftService;
        this.userMapper = userMapper;
        this.contestProblemScoreSyncService = contestProblemScoreSyncService;
        this.tagService = tagService;
        this.notificationService = notificationService;
        this.favoriteService = favoriteService;
        this.jdbcTemplate = jdbcTemplate;
    }

    private final org.springframework.jdbc.core.JdbcTemplate jdbcTemplate;

    /** 题库列表。query 参数对齐前端 ProblemQuery:owner/status/type/difficulty/tag/source/search/assetScope/ownerType/reviewStatus/pageNo/pageSize。
     *  管理端路径（无 solved/tried/todo 内存状态过滤）走 DB 层分页（业界最佳：LIMIT/OFFSET + total），
     *  学生端 solved 类状态过滤保持内存路径（依赖 solved 状态，数据量中等）。 */
    /** 列表查询的公共过滤条件（owner/contextType/manageScope/filters/ownerType/reviewStatus），不含排序与分页 */
    private LambdaQueryWrapper<ProblemEntity> buildListWrapper(Long userId, boolean canManageAll, java.util.Map<String, String> query) {
        LambdaQueryWrapper<ProblemEntity> w = new LambdaQueryWrapper<>();
        String owner = query.get("owner");
        String manageScope = normalizeManageScope(query.get("manageScope"));
        // 管理端「比赛题目/课程题目」tab：contextType=contest(比赛) | course(课程=homework/exam)，null 表示常规题库(asset)
        String contextType = normalizeContextScope(query.get("contextType"));
        boolean contextScope = contextType != null;
        if ("mine".equals(owner)) {
            w.eq(ProblemEntity::getOwnerId, userId);
            if (contextScope) {
                applyContextTypeFilter(w, contextType);
            } else {
                w.eq(ProblemEntity::getKind, "asset");
                if (manageScope != null) {
                    w.eq(ProblemEntity::getOwnerType, manageScope);
                }
            }
        } else if ("all".equals(owner)) {
            if (!canManageAll) throw ApiException.forbidden();
            if (contextScope) {
                applyContextTypeFilter(w, contextType);
            } else {
                w.eq(ProblemEntity::getKind, "asset");
                if (manageScope != null) {
                    w.eq(ProblemEntity::getOwnerType, manageScope);
                }
            }
        } else {
            // 学生端题库:只看已发布的公开题
            w.eq(ProblemEntity::getKind, "asset")
                    .eq(ProblemEntity::getStatus, "published");
            applyPublicAssetClause(w);
        }
        applyFilters(w, query);
        // 管理端 tab 维度（docs/19 服务端化）：ownerType=teacher/admin、reviewStatus=pending 等
        String ownerType = query.get("ownerType");
        if (has(ownerType) && !"all".equals(ownerType)) {
            w.eq(ProblemEntity::getOwnerType, ownerType);
        }
        String reviewStatus = query.get("reviewStatus");
        if (has(reviewStatus) && !"all".equals(reviewStatus)) {
            w.eq(ProblemEntity::getReviewStatus, reviewStatus);
        }
        return w;
    }

    public ProblemListResult list(Long userId, boolean canManageAll, java.util.Map<String, String> query) {
        LambdaQueryWrapper<ProblemEntity> w = buildListWrapper(userId, canManageAll, query);
        String owner = query.get("owner");
        String manageScope = normalizeManageScope(query.get("manageScope"));
        boolean memoryStatusFilter = isMemoryStatusFilter(query.get("status"), userId != null);
        long pageNo = parsePositive(query.get("pageNo"), 1);
        long pageSize = has(query.get("pageNo")) || has(query.get("pageSize")) ? parsePositive(query.get("pageSize"), 12) : 0;
        List<ProblemEntity> problems;
        long total;
        // 列投影：fromList 会把题面大字段全部置 null 丢弃，查询阶段即排除，
        // 避免 statement/samples/judge_config/hints 等 text/JSONB 白白传输（内存过滤路径尤甚）
        if (!memoryStatusFilter) {
            // 管理端/普通查询：DB 层分页（先 count 再 LIMIT/OFFSET）
            Long count = problemMapper.selectCount(w);
            total = count == null ? 0L : count;
            w.select(ProblemEntity::getId, ProblemEntity::getDisplayIndex, ProblemEntity::getTitle,
                    ProblemEntity::getType, ProblemEntity::getDifficulty, ProblemEntity::getKind,
                    ProblemEntity::getOwnerType, ProblemEntity::getOwnerId, ProblemEntity::getAssetScope,
                    ProblemEntity::getStatus, ProblemEntity::getReviewStatus, ProblemEntity::getVisibility,
                    ProblemEntity::getCreatorId, ProblemEntity::getCourseId, ProblemEntity::getOriginProblemId,
                    ProblemEntity::getSourceContextType, ProblemEntity::getSourceContextId,
                    ProblemEntity::getReferenceCount, ProblemEntity::getSource, ProblemEntity::getSubmissionCount,
                    ProblemEntity::getAcceptedCount, ProblemEntity::getTagIds, ProblemEntity::getTimeLimitMs,
                    ProblemEntity::getMemoryLimitMb, ProblemEntity::getTestcaseVersion, ProblemEntity::getPracticeMode,
                    ProblemEntity::getBlankScore, ProblemEntity::getTestcaseId);
            w.orderByAsc(ProblemEntity::getDisplayIndex).orderByAsc(ProblemEntity::getId);
            if (pageSize > 0) {
                w.last("LIMIT " + pageSize + " OFFSET " + Math.max(0, (pageNo - 1) * pageSize));
            }
            problems = problemMapper.selectList(w);
        } else {
            // 学生端 solved/tried/todo：全量取回内存过滤（依赖 solved 状态，无法 SQL 表达）
            w.select(ProblemEntity::getId, ProblemEntity::getDisplayIndex, ProblemEntity::getTitle,
                    ProblemEntity::getType, ProblemEntity::getDifficulty, ProblemEntity::getKind,
                    ProblemEntity::getOwnerType, ProblemEntity::getOwnerId, ProblemEntity::getAssetScope,
                    ProblemEntity::getStatus, ProblemEntity::getReviewStatus, ProblemEntity::getVisibility,
                    ProblemEntity::getCreatorId, ProblemEntity::getCourseId, ProblemEntity::getOriginProblemId,
                    ProblemEntity::getSourceContextType, ProblemEntity::getSourceContextId,
                    ProblemEntity::getReferenceCount, ProblemEntity::getSource, ProblemEntity::getSubmissionCount,
                    ProblemEntity::getAcceptedCount, ProblemEntity::getTagIds, ProblemEntity::getTimeLimitMs,
                    ProblemEntity::getMemoryLimitMb, ProblemEntity::getTestcaseVersion, ProblemEntity::getPracticeMode,
                    ProblemEntity::getBlankScore, ProblemEntity::getTestcaseId);
            w.orderByAsc(ProblemEntity::getDisplayIndex).orderByAsc(ProblemEntity::getId);
            problems = problemMapper.selectList(w);
            total = 0L; // 内存路径在过滤后重算
        }
        Map<Integer, Boolean> solvedMap = userId == null ? Collections.emptyMap() : batchSolveStatus(userId, problems);
        // 管理端列表（owner=mine/all）保留 testcaseId 供"下载样例"；公开题库列表继续剥离（下载接口另有权限校验）
        boolean manageList = "mine".equals(query.get("owner")) || "all".equals(query.get("owner"));
        List<ProblemView> views = problems.stream()
                .map(p -> {
                    ProblemView v = userId == null ? ProblemView.fromList(p, null, null, manageList)
                            : ProblemView.fromList(p, solvedMap.get(p.getId()), solvedMap.containsKey(p.getId()), manageList);
                    // 列表/筛选场景一律仅展示审核通过的标签（pending/rejected 仅在编辑页回显与标签管理中可见）
                    v.setTags(tagService.approvedNamesByIds(p.getTagIds()));
                    return v;
                })
                .toList();
        List<ProblemView> fullFiltered;   // 筛选后全量（内存路径可得；DB 分页路径仅当前页）
        List<ProblemView> pageItems;      // 实际返回的当前页
        if (memoryStatusFilter) {
            fullFiltered = applyStatusFilter(views, query.get("status"), true);
            total = fullFiltered.size();
            pageItems = pageSize > 0 ? pageSlice(fullFiltered, pageNo, pageSize) : fullFiltered;
        } else {
            fullFiltered = views;
            pageItems = views;
        }
        enrichOwnerDisplay(pageItems);
        enrichContextSource(pageItems);
        decorateReferenceCounts(pageItems);
        if (userId != null && !pageItems.isEmpty()) {
            Set<String> favIds = favoriteService.favoritedIds(userId, "problem",
                    pageItems.stream().map(ProblemView::getIdInt).filter(java.util.Objects::nonNull).map(String::valueOf).toList());
            pageItems.forEach(v -> v.setFavorited(v.getIdInt() != null && favIds.contains(String.valueOf(v.getIdInt()))));
        } else {
            pageItems.forEach(v -> v.setFavorited(false));
        }
        // 摘要和标签按完整筛选结果计算，翻页不应改变通过数或知识点数。
        Map<String, Object> meta = memoryStatusFilter ? buildProblemListMeta(fullFiltered)
                : buildBankTopicStats(problemMapper.selectList(buildListWrapper(userId, canManageAll, query)
                        .select(ProblemEntity::getId, ProblemEntity::getTagIds)), userId);
        meta.put("counts", buildProblemTabCounts(userId, canManageAll, owner, manageScope));
        if (pageSize <= 0) pageSize = Math.max(1, pageItems.size());
        return new ProblemListResult(pageItems, pageNo, pageSize, total, meta);
    }

    /**
     * 题库级标签聚合：基于全量题目的 tag_ids 统计 top7 已审核标签。
     * 标签筛选条以全库为口径；同一题的重复标签只计一次。tagService.approvedIdNameMap 过滤未审核标签。
     */
    private Map<String, Object> buildBankTopicStats(List<ProblemEntity> rows, Long userId) {
        Map<Long, Integer> counts = new HashMap<>();
        for (ProblemEntity p : rows) {
            List<Long> ids = p.getTagIds();
            if (ids == null || ids.isEmpty()) continue;
            for (Long id : new java.util.HashSet<>(ids)) counts.merge(id, 1, Integer::sum);
        }
        Map<Long, String> approved = tagService.approvedIdNameMap();
        List<Map.Entry<Long, Integer>> top = counts.entrySet().stream()
                .filter(e -> approved.containsKey(e.getKey()))
                .sorted(Map.Entry.<Long, Integer>comparingByValue().reversed().thenComparing(Map.Entry::getKey))
                .limit(7)
                .toList();
        List<Map<String, Object>> topicTags = new java.util.ArrayList<>();
        for (Map.Entry<Long, Integer> e : top) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("key", approved.get(e.getKey()));
            row.put("label", approved.get(e.getKey()));
            row.put("count", e.getValue());
            topicTags.add(row);
        }
        Map<String, Object> meta = new LinkedHashMap<>();
        meta.put("topicTags", topicTags);
        int knowledge = (int) counts.keySet().stream().filter(approved::containsKey).count();
        Set<Integer> solved = userId == null || rows.isEmpty() ? Set.of() : userProblemStateMapper.publicSolvedIds(userId);
        meta.put("summary", Map.of("total", rows.size(), "knowledgePointCount", knowledge,
                "solvedByMe", (int) rows.stream().filter(p -> solved.contains(p.getId())).count()));
        meta.put("topicTagMoreCount", Math.max(0, knowledge - topicTags.size()));
        return meta;
    }

    /** 按 id 批量取题目视图（我的收藏页用；含 solved/tried/favorited 状态） */
    public List<ProblemView> listByIds(Long userId, boolean canManageAll, List<Integer> ids) {
        if (ids == null || ids.isEmpty()) return List.of();
        List<ProblemEntity> problems = problemMapper.selectBatchIds(ids);
        if (problems.isEmpty()) return List.of();
        Map<Integer, Boolean> solvedMap = userId == null ? Collections.emptyMap() : batchSolveStatus(userId, problems);
        List<ProblemView> views = problems.stream()
                .map(p -> {
                    ProblemView v = userId == null ? ProblemView.fromList(p, null, null)
                            : ProblemView.fromList(p, solvedMap.get(p.getId()), solvedMap.containsKey(p.getId()));
                    v.setTags(tagService.approvedNamesByIds(p.getTagIds()));
                    return v;
                })
                .toList();
        if (userId != null) {
            Set<String> favIds = favoriteService.favoritedIds(userId, "problem",
                    views.stream().map(ProblemView::getIdInt).filter(java.util.Objects::nonNull).map(String::valueOf).toList());
            views.forEach(v -> v.setFavorited(v.getIdInt() != null && favIds.contains(String.valueOf(v.getIdInt()))));
        } else {
            views.forEach(v -> v.setFavorited(false));
        }
        enrichOwnerDisplay(views);
        decorateReferenceCounts(views);
        return views;
    }

    /** 是否走内存状态过滤（solved/tried/todo 依赖 solved 状态，无法 SQL 表达） */
    private boolean isMemoryStatusFilter(String status, boolean loggedIn) {
        if (!loggedIn) return false;
        return "solved".equals(status) || "tried".equals(status) || "todo".equals(status);
    }

    /** 管理端 KPI + tab 计数（owner 条件下一次查询全量统计；列表本身走 DB 分页） */
    private Map<String, Long> buildProblemTabCounts(Long userId, boolean canManageAll, String owner, String manageScope) {
        LambdaQueryWrapper<ProblemEntity> w = new LambdaQueryWrapper<>();
        if ("mine".equals(owner)) {
            if (userId != null) w.eq(ProblemEntity::getOwnerId, userId);
            if (manageScope != null) w.eq(ProblemEntity::getOwnerType, manageScope);
        } else if ("all".equals(owner)) {
            if (manageScope != null) w.eq(ProblemEntity::getOwnerType, manageScope);
        } else {
            return new HashMap<>();
        }
        w.eq(ProblemEntity::getKind, "asset");
        List<ProblemEntity> rows = problemMapper.selectList(w.select(ProblemEntity::getId, ProblemEntity::getOwnerType,
                ProblemEntity::getAssetScope, ProblemEntity::getReviewStatus, ProblemEntity::getStatus,
                ProblemEntity::getVisibility, ProblemEntity::getReferenceCount, ProblemEntity::getCourseId));
        Set<Integer> highReferences = problemMapper.frequentlyReferencedIds();
        Map<String, Long> counts = new HashMap<>();
        for (ProblemEntity row : rows) {
            String ot = row.getOwnerType() == null ? "teacher" : row.getOwnerType();
            String scope = currentAssetScope(row);
            String rv = row.getReviewStatus() == null ? "none" : row.getReviewStatus();
            String st = row.getStatus() == null ? "draft" : row.getStatus();
            counts.merge("owner." + ot, 1L, Long::sum);
            counts.merge("scope." + scope, 1L, Long::sum);
            counts.merge("review." + rv, 1L, Long::sum);
            counts.merge("status." + st, 1L, Long::sum);
            if ("course".equals(row.getVisibility()) || row.getCourseId() != null) {
                counts.merge("visibility.course", 1L, Long::sum);
            }
            if (highReferences.contains(row.getId())) {
                counts.merge("ref.high", 1L, Long::sum);
            }
            if ("published".equals(st) && !"public".equals(scope) && !"pending".equals(rv)) {
                counts.merge("readyForReview", 1L, Long::sum);
            }
        }
        counts.putIfAbsent("owner.teacher", 0L);
        counts.putIfAbsent("owner.admin", 0L);
        counts.putIfAbsent("scope.public", 0L);
        counts.putIfAbsent("scope.personal", 0L);
        counts.putIfAbsent("review.pending", 0L);
        counts.putIfAbsent("review.rejected", 0L);
        counts.putIfAbsent("status.draft", 0L);
        counts.putIfAbsent("status.published", 0L);
        counts.putIfAbsent("status.retired", 0L);
        counts.putIfAbsent("visibility.course", 0L);
        counts.putIfAbsent("readyForReview", 0L);
        counts.putIfAbsent("ref.high", 0L);
        counts.put("total", (long) rows.size());
        // 管理端「比赛题目/课程题目」tab 计数（kind=context，比赛/课程靠 contests.origin 区分）
        if ("mine".equals(owner) || "all".equals(owner)) {
            LambdaQueryWrapper<ProblemEntity> cw = new LambdaQueryWrapper<>();
            if ("mine".equals(owner) && userId != null) cw.eq(ProblemEntity::getOwnerId, userId);
            cw.eq(ProblemEntity::getKind, "context")
                    .select(ProblemEntity::getSourceContextId, ProblemEntity::getSourceContextType);
            Set<String> courseIds = courseActivityIds();
            long contest = 0, course = 0, practice = 0;
            for (ProblemEntity row : problemMapper.selectList(cw)) {
                if ("practice".equals(row.getSourceContextType())) practice++;
                else if (courseIds.contains(row.getSourceContextId())) course++;
                else contest++;
            }
            counts.put("context.contest", contest);
            counts.put("context.course", course);
            counts.put("context.practice", practice);
        }
        return counts;
    }

    /** 返回 problemId → solved(是否有AC)的映射；出现过的题目即视为 tried */
    private Map<Integer, Boolean> batchSolveStatus(Long userId, List<ProblemEntity> problems) {
        if (userId == null || problems.isEmpty()) return java.util.Collections.emptyMap();
        List<Integer> ids = problems.stream().map(ProblemEntity::getId).toList();
        List<Map<String, Object>> rows = userProblemStateMapper.selectUserStates(userId, ids);
        Map<Integer, Boolean> map = new java.util.HashMap<>();
        if (rows != null) {
            for (Map<String, Object> row : rows) {
                // DB 列 problem_id 已改 Integer(V19),直接取 Number 避免 ClassCastException
                Object pidObj = row.get("problemId");
                Object solved = row.get("solved");
                int pidInt = pidObj instanceof Number n ? n.intValue() : -1;
                if (pidInt > 0) {
                    map.put(pidInt, solved instanceof Number n && n.intValue() == 1);
                }
            }
        }
        return map;
    }

    public ProblemBankProgressView myProgress(Long userId) {
        // 进度聚合只用 difficulty/tag_ids/id，投影排除题面大字段
        LambdaQueryWrapper<ProblemEntity> w = new LambdaQueryWrapper<ProblemEntity>()
                .select(ProblemEntity::getId, ProblemEntity::getDifficulty, ProblemEntity::getTagIds)
                .eq(ProblemEntity::getKind, "asset")
                .eq(ProblemEntity::getStatus, "published")
                .orderByAsc(ProblemEntity::getDisplayIndex)
                .orderByAsc(ProblemEntity::getId);
        applyPublicAssetClause(w);
        List<ProblemEntity> problems = problemMapper.selectList(w);
        Map<Integer, Boolean> solvedMap = userId == null ? Collections.emptyMap() : batchSolveStatus(userId, problems);

        int total = problems.size();
        int solved = 0;
        int easySolved = 0, midSolved = 0, hardSolved = 0;
        int easyTotal = 0, midTotal = 0, hardTotal = 0;
        Map<String, int[]> byKnowledge = new HashMap<>();

        for (ProblemEntity problem : problems) {
            boolean isSolved = Boolean.TRUE.equals(solvedMap.get(problem.getId()));
            if (isSolved) solved++;
            switch (problem.getDifficulty()) {
                case "easy" -> {
                    easyTotal++;
                    if (isSolved) easySolved++;
                }
                case "hard" -> {
                    hardTotal++;
                    if (isSolved) hardSolved++;
                }
                default -> {
                    midTotal++;
                    if (isSolved) midSolved++;
                }
            }
            // 知识点聚合只统计审核通过的标签（pending/rejected 对用户不可见，筛选候选也不应出现）
            for (String tag : tagService.approvedNamesByIds(problem.getTagIds())) {
                int[] stat = byKnowledge.computeIfAbsent(tag, key -> new int[2]);
                stat[1]++;
                if (isSolved) stat[0]++;
            }
        }

        Map<LocalDate, Integer> dailyCounts = userId == null ? Collections.emptyMap() : publicDailySubmissionCounts(userId);
        List<Integer> streakCells = buildRecentStreakCells(dailyCounts, 14);
        int streakDays = computeCurrentStreak(dailyCounts);
        double percent = total == 0 ? 0 : (double) solved / total;

        List<ProblemBankProgressView.KnowledgeProgress> byKnowledgeList = byKnowledge.entrySet().stream()
                .map(entry -> ProblemBankProgressView.KnowledgeProgress.builder()
                        .tag(entry.getKey())
                        .solved(entry.getValue()[0])
                        .total(entry.getValue()[1])
                        .build())
                .sorted(Comparator.comparingInt(ProblemBankProgressView.KnowledgeProgress::getTotal).reversed()
                        .thenComparing(ProblemBankProgressView.KnowledgeProgress::getTag))
                .toList();

        return ProblemBankProgressView.builder()
                .percent(percent)
                .solved(solved)
                .total(total)
                .byDifficulty(ProblemBankProgressView.DifficultyProgress.builder()
                        .easy(ProblemBankProgressView.DifficultyBucket.builder().solved(easySolved).total(easyTotal).build())
                        .mid(ProblemBankProgressView.DifficultyBucket.builder().solved(midSolved).total(midTotal).build())
                        .hard(ProblemBankProgressView.DifficultyBucket.builder().solved(hardSolved).total(hardTotal).build())
                        .build())
                .streak(ProblemBankProgressView.StreakProgress.builder()
                        .days(streakDays)
                        .cells(streakCells)
                        .build())
                .byKnowledge(byKnowledgeList)
                .build();
    }

    /** 管理端 context tab 归一：contest(比赛) | course(课程=homework/exam) | practice(练习) | null(常规题库) */
    private String normalizeContextScope(String raw) {
        if (raw == null || raw.isBlank()) return null;
        String v = raw.trim().toLowerCase(Locale.ROOT);
        return "contest".equals(v) || "course".equals(v) || "practice".equals(v) ? v : null;
    }

    /** 课程活动（作业/考试）的活动 id：context 题 sourceContextType 恒为 "contest"（课程建题复用比赛引擎），
     *  比赛题与课程题只能靠 contests.origin='course' 区分。 */
    private Set<String> courseActivityIds() {
        try {
            List<String> ids = jdbcTemplate.queryForList(
                    "SELECT id::text FROM contests WHERE origin = 'course'", String.class);
            return ids.isEmpty() ? Set.of() : new HashSet<>(ids);
        } catch (Exception ex) {
            return Set.of();
        }
    }

    /** context 题过滤：kind=context + 按比赛/课程/练习区分（比赛与课程 sourceContextType 恒为 contest，靠 contests.origin 区分；练习为 practice） */
    private void applyContextTypeFilter(LambdaQueryWrapper<ProblemEntity> w, String contextType) {
        w.eq(ProblemEntity::getKind, "context");
        if ("practice".equals(contextType)) {
            // 练习克隆题：sourceContextType='practice'
            w.eq(ProblemEntity::getSourceContextType, "practice");
            return;
        }
        Set<String> courseIds = courseActivityIds();
        if ("course".equals(contextType)) {
            // 课程题：sourceContextId 属于课程活动（作业/考试）
            if (courseIds.isEmpty()) {
                w.apply("1 = 0");
            } else {
                w.in(ProblemEntity::getSourceContextId, courseIds);
            }
        } else {
            // 比赛题：sourceContextType='contest' 且非课程活动
            w.eq(ProblemEntity::getSourceContextType, "contest");
            if (!courseIds.isEmpty()) {
                w.notIn(ProblemEntity::getSourceContextId, courseIds);
            }
        }
    }

    private void applyFilters(LambdaQueryWrapper<ProblemEntity> w, java.util.Map<String, String> q) {
        String type = q.get("type");
        String difficulty = q.get("difficulty");
        String tag = q.get("tag");
        String source = q.get("source");
        String search = q.get("search");
        String assetScope = q.get("assetScope");
        String practiceMode = q.get("practiceMode");
        if (has(type) && !"all".equals(type)) w.eq(ProblemEntity::getType, type);
        if (has(difficulty) && !"all".equals(difficulty)) w.eq(ProblemEntity::getDifficulty, difficulty);
        if (has(assetScope) && !"all".equals(assetScope)) w.eq(ProblemEntity::getAssetScope, assetScope);
        if (has(practiceMode) && !"all".equals(practiceMode)) w.eq(ProblemEntity::getPracticeMode, practiceMode);
        if (has(source) && !"all".equals(source)) w.eq(ProblemEntity::getSource, source);
        // 标签筛选遵守严格审核语义：仅 approved 标签可筛选（pending/rejected 不对外）
        if (has(tag) && !"all".equals(tag)) {
            Long tagId = tagService.approvedIdByName(tag);
            if (tagId == null) {
                w.last("LIMIT 0");
            } else {
                // 注意用 {0} 占位（MyBatis-Plus apply 不支持裸 ?，否则报 sql not contains {0}）
                w.apply("tag_ids @> {0}::jsonb", "[" + tagId + "]");
            }
        }
        if (has(search)) w.and(x -> x.like(ProblemEntity::getTitle, search)
                .or().apply("problems.id::text LIKE {0}", "%" + search + "%")
                .or().apply("EXISTS (SELECT 1 FROM tags tg WHERE tg.name LIKE {0} AND tg.id::text IN (SELECT jsonb_array_elements_text(problems.tag_ids)))", "%" + search + "%"));
    }

    private boolean has(String s) {
        return StringUtils.hasText(s);
    }

    private List<ProblemView> applyStatusFilter(List<ProblemView> views, String status, boolean loggedIn) {
        if (!has(status) || "all".equals(status) || !loggedIn) return views;
        return views.stream().filter(problem -> switch (status) {
            case "solved" -> Boolean.TRUE.equals(problem.getSolved());
            case "tried" -> Boolean.TRUE.equals(problem.getTried()) && !Boolean.TRUE.equals(problem.getSolved());
            case "todo" -> !Boolean.TRUE.equals(problem.getSolved()) && !Boolean.TRUE.equals(problem.getTried());
            default -> true;
        }).toList();
    }

    private Map<String, Object> buildProblemListMeta(List<ProblemView> views) {
        Set<String> knowledgePoints = new HashSet<>();
        Map<String, Integer> tagCounts = new HashMap<>();
        int solvedByMe = 0;
        for (ProblemView view : views) {
            if (Boolean.TRUE.equals(view.getSolved())) solvedByMe++;
            for (String tag : normalizedTags(view.getTags())) {
                knowledgePoints.add(tag);
                tagCounts.merge(tag, 1, Integer::sum);
            }
        }
        List<Map<String, Object>> topicTags = tagCounts.entrySet().stream()
                .sorted(Map.Entry.<String, Integer>comparingByValue().reversed().thenComparing(Map.Entry::getKey))
                .limit(7)
                .map(entry -> {
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("key", entry.getKey());
                    row.put("label", entry.getKey());
                    row.put("count", entry.getValue());
                    return row;
                })
                .toList();
        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("total", views.size());
        summary.put("solvedByMe", solvedByMe);
        summary.put("knowledgePointCount", knowledgePoints.size());
        Map<String, Object> meta = new LinkedHashMap<>();
        meta.put("summary", summary);
        meta.put("topicTags", topicTags);
        meta.put("topicTagMoreCount", Math.max(0, tagCounts.size() - topicTags.size()));
        return meta;
    }

    private List<ProblemView> pageSlice(List<ProblemView> views, long pageNo, long pageSize) {
        if (pageSize <= 0) return views;
        long from = Math.max(0, (pageNo - 1) * pageSize);
        if (from >= views.size()) return List.of();
        long to = Math.min(views.size(), from + pageSize);
        return new ArrayList<>(views.subList((int) from, (int) to));
    }

    private long parsePositive(String raw, long fallback) {
        if (!has(raw)) return fallback;
        try {
            long value = Long.parseLong(raw.trim());
            return value > 0 ? value : fallback;
        } catch (NumberFormatException ignore) {
            return fallback;
        }
    }

    private Map<LocalDate, Integer> publicDailySubmissionCounts(Long userId) {
        List<Map<String, Object>> rows = userProblemStateMapper.selectDailySubmissionCounts(userId);
        Map<LocalDate, Integer> counts = new HashMap<>();
        for (Map<String, Object> row : rows) {
            LocalDate date = toLocalDate(row.get("submissionDate"));
            if (date == null) continue;
            int count = row.get("count") instanceof Number n ? n.intValue() : 0;
            counts.put(date, count);
        }
        return counts;
    }

    private List<Integer> buildRecentStreakCells(Map<LocalDate, Integer> dailyCounts, int days) {
        LocalDate today = LocalDate.now(ZoneOffset.ofHours(8));
        List<Integer> cells = new ArrayList<>(days);
        for (int i = days - 1; i >= 0; i--) {
            LocalDate date = today.minusDays(i);
            // 真实提交次数（颜色分级由前端按次数区间映射，提示文案展示真实次数）
            cells.add(dailyCounts.getOrDefault(date, 0));
        }
        return cells;
    }

    private int computeCurrentStreak(Map<LocalDate, Integer> dailyCounts) {
        LocalDate cursor = LocalDate.now(ZoneOffset.ofHours(8));
        int days = 0;
        while (dailyCounts.getOrDefault(cursor, 0) > 0) {
            days++;
            cursor = cursor.minusDays(1);
        }
        return days;
    }

    private LocalDate toLocalDate(Object value) {
        if (value instanceof LocalDate localDate) return localDate;
        if (value instanceof java.sql.Date sqlDate) return sqlDate.toLocalDate();
        if (value instanceof java.util.Date date) {
            return date.toInstant().atOffset(ZoneOffset.ofHours(8)).toLocalDate();
        }
        if (value instanceof String s && !s.isBlank()) {
            return LocalDate.parse(s);
        }
        return null;
    }

    private List<String> normalizedTags(List<String> tags) {
        if (tags == null || tags.isEmpty()) return List.of();
        return tags.stream()
                .filter(StringUtils::hasText)
                .map(String::trim)
                .distinct()
                .toList();
    }

    /**
     * 标签可见性（严格审核语义，题目存 tag_ids，展示时按 id join 名字）：
     * - 列表/筛选/他人视角：仅 approved 名字
     * - 编辑回显（作者本人 / 超管）：完整名字（approved + pending + rejected）
     */
    private void decorateTags(ProblemView view, ProblemEntity p, Long userId, boolean canManageAll) {
        boolean self = p.getOwnerId() != null && p.getOwnerId().equals(userId);
        view.setTags(self || canManageAll
                ? tagService.namesByIds(p.getTagIds())
                : tagService.approvedNamesByIds(p.getTagIds()));
    }

    /**
     * 引用数实时统计：该题被多少活动（比赛/课程作业/考试）克隆引用的次数。
     * 引用即克隆——源题被克隆出的题（source_context_type 非空且 origin_problem_id 指向源题）数量。
     * 不维护冗余计数字段（删除引用时自动准确）。
     */
    /** 题目公开审核人：仅 SUPER（problem.review.public 默认只授予超管；ADMIN 额外授权不在 token 内无法查询） */
    private List<Long> problemModeratorIds() {
        return userMapper.selectList(new LambdaQueryWrapper<UserEntity>()
                        .apply("roles::text LIKE '%SUPER%'"))
                .stream().map(UserEntity::getId).toList();
    }

    private void decorateReferenceCounts(List<ProblemView> views) {
        List<Integer> ids = views.stream().map(ProblemView::getIdInt)
                .filter(java.util.Objects::nonNull).distinct().toList();
        Map<Integer, Long> refs = referenceCounts(ids);
        views.forEach(v -> v.setReferenceCount((int) (long) refs.getOrDefault(v.getIdInt(), 0L)));
    }

    private Map<Integer, Long> referenceCounts(List<Integer> ids) {
        if (ids.isEmpty()) return Map.of();
        return problemMapper.selectList(new LambdaQueryWrapper<ProblemEntity>()
                        .in(ProblemEntity::getOriginProblemId, ids)
                        .isNotNull(ProblemEntity::getSourceContextType)
                        .select(ProblemEntity::getOriginProblemId))
                .stream()
                .collect(Collectors.groupingBy(ProblemEntity::getOriginProblemId, Collectors.counting()));
    }

    public ProblemView get(Long userId, boolean canManageAll, Integer id) {
        ProblemEntity p = problemMapper.selectById(id);
        if (p == null) throw ApiException.notFound("题目不存在");
        boolean publicReadable = "published".equals(p.getStatus()) && isPublicAsset(p);
        boolean ownerReadable = userId != null && ownedBy(p, userId);
        if (!publicReadable && !canManageAll && !ownerReadable) {
            throw ApiException.notFound("题目不存在");
        }
        // 管理/拥有者视角返回完整判题配置（编辑页需要 spjCode/答案等）；普通用户返回用户面视图（剥离机密）
        ProblemView view = (canManageAll || ownerReadable)
                ? ProblemView.from(p)
                : ProblemView.fromPublic(p, null, null);
        decorateTags(view, p, userId, canManageAll);
        decorateReferenceCounts(List.of(view));
        enrichOwnerDisplay(view);
        view.setFavorited(userId != null && favoriteService.isFavorite(userId, "problem", String.valueOf(id)));
        return view;
    }

    /**
     * 随机一题。mode=unsolved 且已登录时，优先从未通过的题目中随机；
     * 全部已 AC（或未登录 / 其他 mode）时回退全量随机。
     */
    public ProblemView random(Long userId, String mode) {
        LambdaQueryWrapper<ProblemEntity> w = new LambdaQueryWrapper<ProblemEntity>()
                .eq(ProblemEntity::getKind, "asset")
                .eq(ProblemEntity::getStatus, "published");
        applyPublicAssetClause(w);
        List<ProblemEntity> all = problemMapper.selectList(w);
        if (all.isEmpty()) throw ApiException.notFound("题库为空");

        List<ProblemEntity> pool = all;
        if ("unsolved".equals(mode) && userId != null) {
            Map<Integer, Boolean> solved = batchSolveStatus(userId, all);
            List<ProblemEntity> unsolved = all.stream()
                    .filter(p -> !Boolean.TRUE.equals(solved.get(p.getId())))
                    .toList();
            if (!unsolved.isEmpty()) pool = unsolved;
        }
        ProblemEntity picked = pool.get((int) (System.nanoTime() % pool.size()));
        ProblemView view = ProblemView.fromPublic(picked, null, null);
        decorateTags(view, picked, userId, false);
        enrichOwnerDisplay(view);
        return view;
    }

    @Transactional
    public ProblemView create(Long userId, List<String> roles, boolean canManageAll, java.util.Map<String, Object> payload) {
        // id: 不再读取 payload.id,完全由 PostgreSQL identity + MBP IdType.AUTO 自增分配(insert 后 DB 自动回填 p.id).
        // displayIndex: 用户传入则用(比赛/作业/考试题号 A/B/C 或 1/2/3);否则公共题库留空(列表按 id 排序).
        ProblemEntity p = new ProblemEntity();
        // id 留给 identity(MBP IdType.AUTO 会在 insert 后通过 JDBC getGeneratedKeys 回填)
        String diRaw = str(payload, "displayIndex", "");
        p.setDisplayIndex(diRaw.isBlank() ? null : diRaw.trim());
        p.setTitle(str(payload, "title", "未命名题目"));
        p.setType(normalizedProblemType(str(payload, "type", "program")));
        p.setDifficulty(str(payload, "difficulty", "easy"));
        String kind = normalizedProblemKind(str(payload, "kind", "asset"));
        String ownerType = resolveOwnerTypeForCreate(roles, str(payload, "manageScope", null));
        String sourceContextType = blankToNull(str(payload, "sourceContextType", null));
        String sourceContextId = blankToNull(str(payload, "sourceContextId", null));
        String assetScope = "asset".equals(kind) ? "personal" : null;
        p.setKind(kind);
        p.setOwnerType(ownerType);
        p.setOwnerId(userId);
        p.setAssetScope(assetScope);
        p.setStatus("draft");
        p.setReviewStatus("none");
        p.setCourseId(str(payload, "courseId", null));
        p.setOriginProblemId(intObject(payload.get("originProblemId")));
        p.setSourceContextType(sourceContextType);
        p.setSourceContextId(sourceContextId);
        p.setVisibility(resolveVisibility(kind, ownerType, assetScope, sourceContextType, p.getCourseId()));
        p.setCreatorId(userId);
        p.setSource("自建");
        p.setPracticeMode(normalizedPracticeMode(str(payload, "practiceMode", "acm")));
        insertWithContent(p, userId, canManageAll, payload);
        ProblemView view = ProblemView.from(p);
        decorateTags(view, p, userId, canManageAll);
        enrichOwnerDisplay(view);
        return view;
    }

    /** 归属、题型与计分模式由各引擎确定，题面、判题配置和测试数据在同一事务内写入。 */
    @Transactional
    public void insertWithContent(ProblemEntity p, Long userId, boolean canManageAll, Map<String, Object> payload) {
        // 标签：同步新标签入库（pending），剔除 rejected，题目存 tag_ids（id 关联，重命名自动跟随）
        List<String> rawTags = normalizedTags(toStringList(payload.get("tags")));
        p.setTagIds(tagService.syncProblemTags(userId, rawTags));
        p.setSource(str(payload, "source", p.getSource()));
        p.setTimeLimitMs(intVal(payload, "timeLimitMs", 1000));
        p.setMemoryLimitMb(intVal(payload, "memoryLimitMb", 256));
        p.setTestcaseVersion(1);
        p.setSamples(samplesFromPayload(payload));
        p.setConstraints(str(payload, "constraints", null));
        p.setJudgeConfig(judgeConfigFromPayload(payload, null));
        p.setHints(mapEntries(payload.get("hints")));
        int blankScore = intVal(payload, "blankScore", 100);
        p.setBlankScore(blankScore > 0 ? blankScore : 100);
        p.setStatement(str(payload, "statement", null));
        p.setInputDescription(str(payload, "inputDescription", null));
        p.setOutputDescription(str(payload, "outputDescription", null));
        p.setSampleInput(str(payload, "sampleInput", null));
        p.setSampleOutput(str(payload, "sampleOutput", null));
        p.setSubmissionCount(0);
        p.setAcceptedCount(0);
        p.setReferenceCount(0);
        problemMapper.insert(p);
        // testcaseId 绑定（对齐 update：走 TestcaseService.bind 对账绑定/解绑；id 由 insert 回填）
        if (payload.containsKey("testcaseId")) {
            String newTcId = blankToNull(str(payload, "testcaseId", null));
            testcaseBinder.bind(p.getId(), newTcId, userId);
            p.setTestcaseId(newTcId);
            applyTestcaseEntries(userId, canManageAll, p, payload);
            problemMapper.updateById(p);
        }
    }

    /**
     * 比赛/课程题（kind=context）复制到我的题库（kind=asset）。
     * 仅题目作者本人或管理员可操作；复制后归属当前用户、归属域由 manageScope 决定，
     * 清空 context 关联字段（sourceContextType/sourceContextId），成为独立题库题（originProblemId 溯源）。
     */
    public ProblemView copyContextToAsset(Long userId, List<String> roles, boolean canManageAll,
                                          Integer problemId, String manageScope) {
        ProblemEntity src = problemMapper.selectById(problemId);
        if (src == null || !"context".equals(src.getKind())) {
            throw ApiException.notFound("题目不存在");
        }
        boolean own = src.getOwnerId() != null && src.getOwnerId().equals(userId);
        if (!own && !canManageAll) {
            throw ApiException.forbidden("仅题目作者可复制到我的题库");
        }
        String ownerType = resolveOwnerTypeForCreate(roles, manageScope);
        ProblemEntity clone = new ProblemEntity();
        clone.setTitle(src.getTitle());
        clone.setType(src.getType());
        clone.setDifficulty(src.getDifficulty());
        clone.setKind("asset");
        clone.setOwnerType(ownerType);
        clone.setOwnerId(userId);
        clone.setAssetScope("personal");
        clone.setStatus("draft");
        clone.setReviewStatus("none");
        clone.setVisibility(resolveVisibility("asset", ownerType, "personal", null, null));
        clone.setCreatorId(userId);
        clone.setOriginProblemId(src.getId());
        clone.setSourceContextType(null);
        clone.setSourceContextId(null);
        clone.setTagIds(src.getTagIds() == null ? List.of() : new ArrayList<>(src.getTagIds()));
        clone.setKnowledgeTag(src.getKnowledgeTag());
        clone.setSource(src.getSource());
        clone.setPracticeMode(src.getPracticeMode());
        clone.setStatement(src.getStatement());
        clone.setInputDescription(src.getInputDescription());
        clone.setOutputDescription(src.getOutputDescription());
        clone.setSampleInput(src.getSampleInput());
        clone.setSampleOutput(src.getSampleOutput());
        clone.setSamples(src.getSamples() == null ? List.of() : new ArrayList<>(src.getSamples()));
        clone.setConstraints(src.getConstraints());
        clone.setTimeLimitMs(src.getTimeLimitMs());
        clone.setMemoryLimitMb(src.getMemoryLimitMb());
        clone.setTestcaseVersion(src.getTestcaseVersion());
        clone.setJudgeConfig(src.getJudgeConfig() == null ? new HashMap<>() : new HashMap<>(src.getJudgeConfig()));
        clone.setHints(src.getHints() == null ? List.of() : new ArrayList<>(src.getHints()));
        clone.setBlankScore(src.getBlankScore());
        clone.setTestcaseId(src.getTestcaseId());
        clone.setSubmissionCount(0);
        clone.setAcceptedCount(0);
        clone.setReferenceCount(0);
        clone.setRejudgeVersion(0);
        problemMapper.insert(clone);
        ProblemView view = ProblemView.from(clone);
        decorateTags(view, clone, userId, canManageAll);
        return view;
    }

    /** 调用方已校验活动和题单权限。课程引擎委托不授予题库管理权。 */
    @Transactional
    public void updateContextContent(AuthPrincipal me, String type, String activityId, Integer id,
                                     Object content, String label) {
        if (!(content instanceof Map<?, ?> fields)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "题目内容格式错误");
        }
        boolean canManageAll = me.can(Capability.PROBLEM_MANAGE_ALL);
        ProblemEntity problem = requireOwned(me.userId(), canManageAll, id);
        if (!"context".equals(problem.getKind()) || !type.equals(problem.getSourceContextType())
                || !activityId.equals(problem.getSourceContextId())) {
            throw ApiException.conflict("题目不属于当前活动");
        }
        Map<String, Object> patch = new HashMap<>();
        fields.forEach((key, value) -> patch.put(String.valueOf(key), value));
        // 题号仅接受题单已校验的值，活动编辑不改变资产审核和公开范围。
        patch.keySet().removeAll(Set.of("displayIndex", "assetScope", "visibility", "reviewStatus"));
        if (label != null) patch.put("displayIndex", label);
        updateContent(me.userId(), canManageAll, id, patch, problem);
    }

    /**
     * 编辑题目。只允许改「题面+基础配置+绑定测试数据」这一组字段——
     * type/visibility/practiceMode 属于创建期定案（避免已发布题目行为悄悄变化），
     * status 走 publish/retire/review 独立接口。
     * testcaseId 由前端拿"上传接口返回的 id"再回填过来，本方法只做绑定校验和引用改写。
     *
     */
    @Transactional
    public ProblemView update(Long userId, boolean canManageAll, Integer id, java.util.Map<String, Object> patch) {
        return updateContent(userId, canManageAll, id, patch, requireOwned(userId, canManageAll, id));
    }

    private ProblemView updateContent(Long userId, boolean canManageAll, Integer id,
                                      Map<String, Object> patch, ProblemEntity p) {
        JudgeSettings before = JudgeSettings.of(p);

        if (patch.containsKey("title")) p.setTitle(str(patch, "title", p.getTitle()));
        if (patch.containsKey("displayIndex")) {
            String di = str(patch, "displayIndex", p.getDisplayIndex());
            p.setDisplayIndex(di == null || di.isBlank() ? null : di.trim());
        }
        if (patch.containsKey("type")) p.setType(normalizedProblemType(str(patch, "type", p.getType())));
        if (patch.containsKey("difficulty")) p.setDifficulty(str(patch, "difficulty", p.getDifficulty()));
        if (patch.containsKey("source")) p.setSource(str(patch, "source", p.getSource()));
        if (patch.containsKey("statement")) p.setStatement(str(patch, "statement", p.getStatement()));
        if (patch.containsKey("inputDescription")) p.setInputDescription(str(patch, "inputDescription", p.getInputDescription()));
        if (patch.containsKey("outputDescription")) p.setOutputDescription(str(patch, "outputDescription", p.getOutputDescription()));
        if (patch.containsKey("sampleInput")) p.setSampleInput(str(patch, "sampleInput", p.getSampleInput()));
        if (patch.containsKey("sampleOutput")) p.setSampleOutput(str(patch, "sampleOutput", p.getSampleOutput()));
        if (patch.containsKey("samples")) p.setSamples(samplesFromPayload(patch));
        if (patch.containsKey("constraints")) p.setConstraints(str(patch, "constraints", p.getConstraints()));
        if (patch.containsKey("allowedLanguages") || patch.containsKey("checkerType")
                || patch.containsKey("stopOnFirstFailure") || patch.containsKey("reportMode")
                || patch.containsKey("spjCode") || patch.containsKey("spjLanguage")
                || patch.containsKey("functionTemplates") || patch.containsKey("blankConfig")) {
            p.setJudgeConfig(judgeConfigFromPayload(patch, p.getJudgeConfig()));
        }
        if (patch.containsKey("hints")) p.setHints(mapEntries(patch.get("hints")));
        if (patch.containsKey("practiceMode")) {
            String nextPracticeMode = normalizedPracticeMode(str(patch, "practiceMode", p.getPracticeMode()));
            if (!nextPracticeMode.equalsIgnoreCase(p.getPracticeMode())) {
                throw new ApiException(ErrorCode.CONFLICT, "题目创建后不能修改判分模式");
            }
        }
        if (patch.containsKey("assetScope")) {
            if (!canManageAll) {
                throw ApiException.forbidden("只有超管可以直接调整题库公开状态");
            }
            p.setAssetScope(normalizedAssetScope(str(patch, "assetScope", p.getAssetScope()),
                    currentAssetScope(p)));
            if ("public".equals(currentAssetScope(p))) {
                p.setReviewStatus("approved");
            } else if ("approved".equalsIgnoreCase(currentReviewStatus(p))) {
                p.setReviewStatus("none");
            }
            p.setVisibility(resolveVisibility(currentKind(p), currentOwnerType(p), currentAssetScope(p), p.getSourceContextType(), p.getCourseId()));
        } else if (patch.containsKey("visibility")) {
            p.setVisibility(str(patch, "visibility", p.getVisibility()));
        }
        if (patch.containsKey("reviewStatus")) {
            if (!canManageAll) throw ApiException.forbidden("只有超管可以调整审核状态");
            p.setReviewStatus(normalizedReviewStatus(str(patch, "reviewStatus", p.getReviewStatus())));
        }
        if (patch.containsKey("blankScore")) {
            int bs = intVal(patch, "blankScore", 100);
            p.setBlankScore(bs > 0 ? bs : 100);
        }
        if (patch.containsKey("timeLimitMs")) p.setTimeLimitMs(intVal(patch, "timeLimitMs", p.getTimeLimitMs() == null ? 1000 : p.getTimeLimitMs()));
        if (patch.containsKey("memoryLimitMb")) p.setMemoryLimitMb(intVal(patch, "memoryLimitMb", p.getMemoryLimitMb() == null ? 256 : p.getMemoryLimitMb()));
        if (patch.containsKey("tags")) {
            List<String> rawTags = normalizedTags(toStringList(patch.get("tags")));
            p.setTagIds(tagService.syncProblemTags(userId, rawTags));   // 新标签自动入库 pending；rejected 剔除；存 id
        }
        // testcaseId：由 TestcaseService.bind() 处理绑定/解绑对账，不在这里直改
        if (patch.containsKey("testcaseId")) {
            String newTcId = blankToNull(str(patch, "testcaseId", null));
            testcaseBinder.bind(id, newTcId, userId);
            p.setTestcaseId(newTcId);
        }
        if ("published".equals(p.getStatus())) requirePublishable(p);
        boolean entriesChanged = applyTestcaseEntries(userId, canManageAll, p, patch);
        if (entriesChanged || !before.equals(JudgeSettings.of(p))) {
            p.setTestcaseVersion(Objects.requireNonNullElse(p.getTestcaseVersion(), 1) + 1);
        }
        p.setUpdatedAt(OffsetDateTime.now());
        // MyBatis 默认忽略 null，显式清空已解绑字段。
        var fields = new com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper<ProblemEntity>()
                .eq(ProblemEntity::getId, id)
                .set(patch.containsKey("testcaseId") && p.getTestcaseId() == null, ProblemEntity::getTestcaseId, null)
                .set(patch.containsKey("displayIndex") && p.getDisplayIndex() == null, ProblemEntity::getDisplayIndex, null);
        problemMapper.update(p, fields);
        contestProblemScoreSyncService.syncByProblem(p);
        ProblemView view = ProblemView.from(p);
        decorateTags(view, p, userId, canManageAll);
        enrichOwnerDisplay(view);
        return view;
    }

    private int intVal(java.util.Map<String, Object> m, String k, int def) {
        Object v = m.get(k);
        if (v == null) return def;
        if (v instanceof Number n) return n.intValue();
        try { return Integer.parseInt(String.valueOf(v)); } catch (NumberFormatException e) { return def; }
    }

    /** 从 payload 取 allowedLanguages/checkerType 合并到 judgeConfig */
    @SuppressWarnings("unchecked")
    private java.util.Map<String, Object> judgeConfigFromPayload(
            java.util.Map<String, Object> payload, java.util.Map<String, Object> existing) {
        java.util.Map<String, Object> jc = existing != null
                ? new java.util.LinkedHashMap<>(existing)
                : new java.util.LinkedHashMap<>();
        if (payload.containsKey("allowedLanguages")) {
            Object v = payload.get("allowedLanguages");
            if (v instanceof java.util.List<?> l) {
                jc.put("allowedLanguages", l.stream().map(String::valueOf).toList());
            }
        }
        if (payload.containsKey("checkerType")) {
            jc.put("checkerType", str(payload, "checkerType", "standard"));
        }
        if (payload.containsKey("stopOnFirstFailure")) {
            jc.put("stopOnFirstFailure", str(payload, "stopOnFirstFailure", "inherit"));
        }
        if (payload.containsKey("reportMode")) {
            jc.put("reportMode", str(payload, "reportMode", "inherit"));
        }
        if (payload.containsKey("spjCode")) {
            String spjCode = str(payload, "spjCode", null);
            if (spjCode != null && !spjCode.isBlank()) {
                // spjLanguage 可选，默认 cpp17
                String spjLang = str(payload, "spjLanguage", "cpp17");
                java.util.Map<String, Object> spj = new java.util.LinkedHashMap<>();
                spj.put("language", spjLang);
                spj.put("sourceCode", spjCode);
                jc.put("spj", spj);
            } else {
                jc.remove("spj");
            }
        }
        if (payload.containsKey("functionTemplates")) {
            // { "cpp17": { "skeleton": "...", "wrapper": "..." } }
            Object v = payload.get("functionTemplates");
            if (v instanceof java.util.Map<?, ?> ft) {
                jc.put("functionTemplates", ft);
            }
        }
        if (payload.containsKey("blankConfig")) {
            Object v = payload.get("blankConfig");
            if (v instanceof java.util.Map<?, ?> bc) {
                jc.put("blankConfig", bc);
            }
        }
        // hints 不再写入 judgeConfig — 它是 Problem 的独立列
        return jc;
    }

    @SuppressWarnings("unchecked")
    private java.util.List<java.util.Map<String, Object>> samplesFromPayload(java.util.Map<String, Object> payload) {
        return mapEntries(payload.get("samples"));
    }

    @SuppressWarnings("unchecked")
    private List<Map<String, Object>> mapEntries(Object v) {
        if (v instanceof java.util.List<?> l) {
            return l.stream()
                    .filter(x -> x instanceof java.util.Map<?, ?>)
                    .map(x -> (java.util.Map<String, Object>) x)
                    .toList();
        }
        return java.util.List.of();
    }

    @SuppressWarnings("unchecked")
    private java.util.List<String> toStringList(Object v) {
        if (v instanceof java.util.List<?> l) return l.stream().map(String::valueOf).toList();
        if (v instanceof String s && !s.isBlank()) {
            return java.util.Arrays.stream(s.split(",")).map(String::trim).filter(x -> !x.isEmpty()).toList();
        }
        return java.util.List.of();
    }

    @Transactional
    public boolean delete(Long userId, boolean canManageAll, Integer id) {
        ProblemEntity p = requireOwned(userId, canManageAll, id);
        // 仅 draft 或无提交无引用可删(01 §4.6);其余走下架
        if (!"draft".equals(p.getStatus()) && (p.getSubmissionCount() > 0 || p.getReferenceCount() > 0)) {
            throw ApiException.conflict("题目已有提交或被引用,不能删除,请改为下架");
        }
        deleteWithTestcase(id);
        return true;
    }

    @Transactional
    public void deleteWithTestcase(Integer id) {
        ProblemEntity problem = lockedProblem(id);
        if (problem == null) return;
        testcaseBinder.unbindProblem(problem.getTestcaseId(), id);
        problemMapper.deleteById(id);
    }

    @Transactional
    public ProblemView publish(Long userId, boolean canManageAll, Integer id) {
        ProblemEntity p = requireOwned(userId, canManageAll, id);
        requirePublishable(p);
        p.setStatus("published");
        p.setVisibility(resolveVisibility(currentKind(p), currentOwnerType(p), currentAssetScope(p), p.getSourceContextType(), p.getCourseId()));
        problemMapper.updateById(p);
        ProblemView view = ProblemView.from(p);
        decorateTags(view, p, userId, canManageAll);
        enrichOwnerDisplay(view);
        return view;
    }

    @Transactional
    public ProblemView retire(Long userId, boolean canManageAll, Integer id) {
        ProblemEntity p = requireOwned(userId, canManageAll, id);
        p.setStatus("retired");
        if ("pending".equals(currentReviewStatus(p))) p.setReviewStatus("none");
        problemMapper.updateById(p);
        ProblemView view = ProblemView.from(p);
        decorateTags(view, p, userId, canManageAll);
        enrichOwnerDisplay(view);
        return view;
    }

    /** 提交公开审核：个人资产题进入 review_status=pending。 */
    @Transactional
    public ProblemView submitReview(Long userId, boolean canManageAll, Integer id) {
        ProblemEntity p = requireOwned(userId, canManageAll, id);
        if (!"asset".equals(currentKind(p))) {
            throw ApiException.conflict("只有题库资产题可以提交公开审核");
        }
        if (!"published".equals(p.getStatus())) {
            throw ApiException.conflict("只有已发布题目可以提交公开审核");
        }
        if ("public".equals(currentAssetScope(p))) {
            throw ApiException.conflict("该题已在公共题库中");
        }
        if ("pending".equals(currentReviewStatus(p))) {
            throw ApiException.conflict("该题已在审核中");
        }
        p.setReviewStatus("pending");
        problemMapper.updateById(p);
        // 通知管理员/超管：题目公开申请待审核（跳超管题目管理页审核 tab）
        String title = p.getTitle() == null ? "" : p.getTitle();
        notificationService.notifyMany(problemModeratorIds(), "audit",
                "题目《" + title + "》提交了公开审核申请", null,
                "/super/problems?tab=review", "problem", String.valueOf(p.getId()), userId);
        ProblemView view = ProblemView.from(p);
        decorateTags(view, p, userId, canManageAll);
        enrichOwnerDisplay(view);
        return view;
    }

    /** 审核(超管/授权管理员):pass→公共资产发布, reject→review_status=rejected。 */
    @Transactional
    public ProblemView review(boolean canReview, Integer id, boolean pass) {
        if (!canReview) throw ApiException.forbidden();
        ProblemEntity p = lockedProblem(id);
        if (p == null) throw ApiException.notFound("题目不存在");
        if (!"asset".equals(currentKind(p))) {
            throw ApiException.conflict("只有题库资产题可以审核公开");
        }
        if (!"published".equals(p.getStatus()) || !"pending".equals(currentReviewStatus(p))) {
            throw ApiException.conflict("题目不在待审核状态，请刷新列表");
        }
        if (pass) {
            requirePublishable(p);
            p.setAssetScope("public");
            p.setReviewStatus("approved");
            p.setVisibility("public");
            p.setStatus("published");
        } else {
            p.setAssetScope("personal");
            p.setReviewStatus("rejected");
            p.setVisibility(resolveVisibility(currentKind(p), currentOwnerType(p), currentAssetScope(p), p.getSourceContextType(), p.getCourseId()));
        }
        problemMapper.updateById(p);
        // 审核结果通知申请者：通过→我的题目「已公开」tab，驳回→「全部」tab（docs/20）
        Long applicant = p.getCreatorId() != null ? p.getCreatorId() : p.getOwnerId();
        if (applicant != null) {
            String verdict = pass ? "已通过审核，已进入公共题库" : "未通过审核";
            String pTitle = p.getTitle() == null ? "" : p.getTitle();
            notificationService.notify(applicant, "audit_result",
                    "题目《" + pTitle + "》" + verdict,
                    null, pass ? "/admin/problems?tab=public" : "/admin/problems?tab=all",
                    "problem", String.valueOf(p.getId()), null);
        }
        ProblemView view = ProblemView.from(p);
        decorateTags(view, p, null, true); // 审核视角 = 管理视角：展示完整标签
        enrichOwnerDisplay(view);
        return view;
    }

    /** 超管控制题目是否显示在公共题库。 */
    @Transactional
    public ProblemView setPublicVisibility(boolean canManageAll, Integer id, boolean publicVisible) {
        if (!canManageAll) throw ApiException.forbidden();
        ProblemEntity p = lockedProblem(id);
        if (p == null) throw ApiException.notFound("题目不存在");
        if (!"asset".equals(currentKind(p))) {
            throw ApiException.conflict("活动题不能直接调整公共题库可见性");
        }
        if (!"published".equals(p.getStatus())) {
            throw ApiException.conflict("只有已发布题目才能调整公共题库可见性");
        }
        if (publicVisible) {
            requirePublishable(p);
            p.setAssetScope("public");
            p.setReviewStatus("approved");
            p.setVisibility("public");
        } else {
            p.setAssetScope("personal");
            p.setReviewStatus("none");
            p.setVisibility(resolveVisibility(currentKind(p), currentOwnerType(p), currentAssetScope(p), p.getSourceContextType(), p.getCourseId()));
        }
        problemMapper.updateById(p);
        ProblemView view = ProblemView.from(p);
        decorateTags(view, p, null, canManageAll); // 超管视角：仅超管时展示完整标签
        enrichOwnerDisplay(view);
        return view;
    }

    // ── SPJ 编译测试 ──

    /** SPJ 编译测试响应。verdict: OK / CE / SE。 */
    public record TestSpjResponse(String verdict, String compileOutput) {}

    /** 编译测试请求体：前端传当前编辑器里的源码和语言；为空则回退到数据库。 */
    public record TestSpjRequest(String source, String language) {}

    /**
     * 编译题目的 SPJ 代码。题目必须存在。
     * 优先使用请求体里传入的 source + language（反映编辑器当前内容），
     * 请求体为空则回退到已保存的 judgeConfig.spj。
     * 仅校验题目所有权/管理能力，调用方应确保请求者有权编辑该题目。
     */
    public TestSpjResponse testSpjCompile(Integer problemId, TestSpjRequest body) {
        ProblemEntity p = problemMapper.selectById(problemId);
        if (p == null) throw ApiException.notFound("题目不存在");

        String source;
        String language;
        if (body != null && body.source != null && !body.source.isBlank()) {
            // 前端传入当前编辑器内容，直接使用
            source = body.source;
            language = body.language != null && !body.language.isBlank() ? body.language : "cpp17";
        } else {
            // 回退：从数据库读取
            Map<String, Object> jc = p.getJudgeConfig();
            if (jc == null || !"spj".equals(jc.get("checkerType"))) {
                throw new ApiException(ErrorCode.VALIDATION_FAILED, "题目未启用 SPJ");
            }
            @SuppressWarnings("unchecked")
            Map<String, Object> spj = (Map<String, Object>) jc.get("spj");
            if (spj == null || spj.get("sourceCode") == null
                    || ((String) spj.get("sourceCode")).isBlank()) {
                throw new ApiException(ErrorCode.VALIDATION_FAILED, "题目未上传 SPJ 源码");
            }
            source = (String) spj.get("sourceCode");
            language = spj.get("language") instanceof String s && !s.isBlank() ? s : "cpp17";
        }
        JudgerClient.SpjCompileResult cr;
        try {
            cr = judgerClient.testSpjCompile(source, language);
        } catch (IOException | InterruptedException e) {
            // 让全局异常处理器以 500 包络返回；具体信息不暴露客户端
            Thread.currentThread().interrupt();
            throw new ApiException(ErrorCode.INTERNAL_ERROR, "SPJ 编译服务调用失败，请稍后再试");
        } catch (RuntimeException e) {
            throw new ApiException(ErrorCode.INTERNAL_ERROR, "SPJ 编译服务调用失败，请稍后再试");
        }
        return new TestSpjResponse(cr.verdict(), cr.compileOutput());
    }

    // 题面与提示的修改不影响已经排队的判题任务。
    private record JudgeSettings(String type, String testcaseId, Integer timeMs, Integer memoryMb,
                                 Integer blankScore, Map<String, Object> config) {
        static JudgeSettings of(ProblemEntity p) {
            return new JudgeSettings(p.getType(), p.getTestcaseId(), p.getTimeLimitMs(), p.getMemoryLimitMb(),
                    "blank".equals(p.getType()) ? p.getBlankScore() : null,
                    p.getJudgeConfig() == null ? Map.of() : p.getJudgeConfig());
        }
    }

    // ── 做题页统一响应 (ProblemSolveEnvelope) ──

    /**
     * 经上下文解析器校验权限(接口总约定 §14.2)。
     * 校验失败直接抛 ApiException(由全局异常处理器转 HTTP 状态码)。
     */
    public ProblemSolveContextResult resolveContext(Long userId, Integer problemId,
                                                    String contextType, String contextId) {
        return contextResolver.resolveForSolve(userId, problemId, contextType, contextId);
    }

    /**
     * 组装做题页统一响应。public 版：context 为 null，policy 由 resolver 提供，
     * myState 从提交记录实时计算，navigation 基于题库列表 displayIndex 顺序。
     *
     * @param userId    当前用户（未登录传 null）
     * @param problemId 题目 ID
     * @param contextType 场景类型（public/course/homework/contest/exam）
     * @param contextId   场景 ID（public 为 null）
     * @param policy     resolver 已校验通过的权限策略(不为 null)
     */
    public ProblemSolveEnvelope getForSolve(Long userId, Integer problemId,
                                            String contextType, String contextId,
                                            ProblemSolveContextResult resolved) {
        ProblemEntity p = problemMapper.selectById(problemId);
        // resolver 已校验存在性,此处为防御性再查(resolver 内部也查了一次,可优化)
        if (p == null) throw ApiException.notFound("题目不存在");
        ContextPolicy policy = resolved.getPolicy();

        ProblemView problem = ProblemView.fromPublic(p, null, null);
        // 严格标签语义：做题页（用户端）非作者视角仅展示审核通过的标签
        decorateTags(problem, p, userId, false);
        problem.setFavorited(userId != null && favoriteService.isFavorite(userId, "problem", String.valueOf(problemId)));

        // 用户状态（未登录则全为 none）
        ProblemSolveEnvelope.UserProblemState state = userId != null
                ? buildUserProblemState(userId, problemId, contextType, contextId, policy)
                : ProblemSolveEnvelope.UserProblemState.builder()
                .practiceStatus("none")
                .contextStatus("none")
                .build();

        // 提交次数
        int usedSubmissions = userId != null
                ? countSubmissions(userId, problemId, contextType, contextId)
                : 0;

        // 草稿恢复(V15, FR-P0232): 按场景读取,无则为 null
        DraftEntity draft = userId != null
                ? draftService.findDraft(userId, problemId, contextType, contextId)
                : null;
        ProblemSolveEnvelope.CodeDraft myDraft = draft != null
                ? ProblemSolveEnvelope.CodeDraft.builder().language(draft.getLanguage()).code(draft.getCode()).build()
                : null;

        return ProblemSolveEnvelope.builder()
                .problem(problem)
                .context(toEnvelopeContext(resolved.getContext()))
                .policy(ProblemSolveEnvelope.SolvePolicy.builder()
                        .canSubmit(policy.isCanSubmit())
                        .rejectReason(policy.getRejectReason())
                        .resultHidden(policy.getFreezeHiddenAt() != null)
                        .maxSubmissions(policy.getMaxSubmissions())
                        .usedSubmissions(usedSubmissions)
                        .contestRunKind(policy.getContestRunKind())
                        .contestScoreEligible(policy.isContestScoreEligible())
                        .build())
                .myState(state)
                .myDraft(myDraft)
                .navigation(toEnvelopeNavigation(resolved.getNavigation()))
                .discussionPolicy(ProblemSolveEnvelope.DiscussionPolicy.builder()
                        .canDiscuss(!Boolean.FALSE.equals(policy.getProblemDiscussionEnabled()))
                        .canCreate(!Boolean.FALSE.equals(policy.getProblemDiscussionEnabled()))
                        .build())
                .solutionPolicy(ProblemSolveEnvelope.SolutionPolicy.builder()
                        .canView(!Boolean.FALSE.equals(policy.getProblemDiscussionEnabled()))
                        .officialOnly(true).build())
                .build();
    }

    private ProblemSolveEnvelope.ContextProblemView toEnvelopeContext(ProblemContextView context) {
        if (context == null) return null;
        return ProblemSolveEnvelope.ContextProblemView.builder()
                .contextType(context.getContextType())
                .contextId(context.getContextId())
                .activityId(context.getActivityId())
                .contextTitle(context.getContextTitle())
                .examMode(context.getExamMode())
                .virtual(context.getVirtual())
                .label(context.getLabel())
                .aliasTitle(context.getAliasTitle())
                .score(context.getScore())
                .timeWindowStart(context.getTimeWindowStart())
                .timeWindowEnd(context.getTimeWindowEnd())
                .build();
    }

    private ProblemSolveEnvelope.ProblemNavigation toEnvelopeNavigation(ProblemNavigationView navigation) {
        if (navigation == null) return null;
        return ProblemSolveEnvelope.ProblemNavigation.builder()
                .prevProblemId(navigation.getPrevProblemId())
                .nextProblemId(navigation.getNextProblemId())
                .listHref(navigation.getListHref())
                .total(navigation.getTotal())
                .currentIndex(navigation.getCurrentIndex())
                .build();
    }

    /** 保存草稿(V15, FR-P0232): 防抖 2–3s 前端触发,不产生提交记录 */
    public void saveDraft(Long userId, Integer problemId, String contextType, String contextId,
                          String language, String code) {
        if (userId == null) return;
        String type = contextType == null || contextType.isBlank() ? "public"
                : contextType.trim().toLowerCase(java.util.Locale.ROOT);
        String scope = "public".equals(type) ? null : contextId;
        resolveContext(userId, problemId, type, scope);
        draftService.saveDraft(userId, problemId, type, scope, language, code);
    }

    /** 从提交记录计算用户题目状态 */
    private ProblemSolveEnvelope.UserProblemState buildUserProblemState(Long userId, Integer problemId,
                                                                        String contextType, String contextId,
                                                                        ContextPolicy policy) {
        java.util.Map<String, Object> best = userProblemStateMapper.selectBestSubmission(userId, problemId);
        String latestId = userProblemStateMapper.selectLatestSubmissionId(userId, problemId);
        boolean useLastContestSubmission = "last_submission".equalsIgnoreCase(policy.getContestScoringMode());
        java.util.Map<String, Object> contextBest = "public".equals(contextType)
                ? best
                : useLastContestSubmission
                    ? userProblemStateMapper.selectLastJudgedSubmissionInContext(userId, problemId, contextType, contextId)
                    : userProblemStateMapper.selectBestSubmissionInContext(userId, problemId, contextType, contextId);
        String contextLatestId = "public".equals(contextType)
                ? latestId
                : userProblemStateMapper.selectLatestSubmissionIdInContext(userId, problemId, contextType, contextId);

        String practiceStatus = "none";
        Integer bestScore = null;
        if (best != null) {
            bestScore = best.get("score") instanceof Number n ? n.intValue() : null;
            String verdict = String.valueOf(best.get("verdict"));
            practiceStatus = "AC".equals(verdict) ? "ac" : "tried";
        }

        boolean strictFreeze = policy.getFreezeHiddenAt() != null;
        boolean hasHiddenContextSubmission = false;
        if (strictFreeze && !"public".equals(contextType)) {
            try {
                java.time.OffsetDateTime cutoff = java.time.OffsetDateTime.parse(policy.getFreezeHiddenAt());
                hasHiddenContextSubmission = userProblemStateMapper.countSubmissionsInContextFrom(
                        userId, problemId, contextType, contextId, cutoff) > 0;
                contextBest = useLastContestSubmission
                        ? userProblemStateMapper.selectLastJudgedSubmissionInContextBefore(
                                userId, problemId, contextType, contextId, cutoff)
                        : userProblemStateMapper.selectBestSubmissionInContextBefore(
                                userId, problemId, contextType, contextId, cutoff);
            } catch (Exception ignored) {
                contextBest = null;
            }
        }
        boolean hideContextResult = strictFreeze && contextBest == null && hasHiddenContextSubmission;
        String contextStatus = "none";
        if (contextBest != null) {
            Integer contextScore = contextBest.get("score") instanceof Number n ? n.intValue() : null;
            String verdict = String.valueOf(contextBest.get("verdict"));
            if (hideContextResult) {
                contextStatus = "submitted";
                bestScore = null;
            } else if ("AC".equals(verdict)) {
                contextStatus = "ac";
                bestScore = contextScore;
            } else if (contextScore != null && contextScore > 0) {
                contextStatus = "partial";
                bestScore = contextScore;
            } else {
                contextStatus = "tried";
                bestScore = contextScore;
            }
        } else if (contextLatestId != null) {
            contextStatus = "submitted";
        }

        return ProblemSolveEnvelope.UserProblemState.builder()
                .practiceStatus(practiceStatus)
                .contextStatus(contextStatus)
                .hasHiddenContextSubmission(hasHiddenContextSubmission)
                .bestScore("public".equals(contextType) || !hideContextResult ? bestScore : null)
                .latestSubmissionId("public".equals(contextType) ? latestId : contextLatestId)
                .build();
    }

    private int countSubmissions(Long userId, Integer problemId, String contextType, String contextId) {
        if ("public".equals(contextType)) {
            return userProblemStateMapper.countSubmissions(userId, problemId);
        }
        return userProblemStateMapper.countSubmissionsInContext(userId, problemId, contextType, contextId);
    }

    private ProblemEntity lockedProblem(Integer id) {
        return problemMapper.selectOne(new LambdaQueryWrapper<ProblemEntity>()
                .eq(ProblemEntity::getId, id).last("FOR UPDATE"));
    }

    private boolean applyTestcaseEntries(Long userId, boolean canManageAll, ProblemEntity problem, Map<String, Object> body) {
        if (problem.getTestcaseId() != null && body.get("testcaseEntries") instanceof List<?> entries && !entries.isEmpty()) {
            return testcaseBinder.editEntries(userId, canManageAll, problem.getTestcaseId(), Map.of("entries", entries)).changed();
        }
        return false;
    }

    public void requirePublishable(ProblemEntity problem) {
        Map<String, Object> config = problem.getJudgeConfig() == null ? Map.of() : problem.getJudgeConfig();
        if ("blank".equals(problem.getType())) {
            if (!(config.get("blankConfig") instanceof Map<?, ?> blank)
                    || !(blank.get("answer") instanceof String answer) || answer.isBlank()) {
                throw new ApiException(ErrorCode.PROBLEM_NOT_PUBLISHABLE, "填空题未配置参考答案，无法发布");
            }
            return;
        }
        if (problem.getTimeLimitMs() == null || problem.getTimeLimitMs() <= 0
                || problem.getMemoryLimitMb() == null || problem.getMemoryLimitMb() <= 0) {
            throw new ApiException(ErrorCode.PROBLEM_NOT_PUBLISHABLE, "时间和内存限制必须为正数");
        }
        if (!StringUtils.hasText(problem.getTestcaseId()) || testcaseBinder.get(problem.getTestcaseId()).getCaseCount() <= 0) {
            throw new ApiException(ErrorCode.PROBLEM_NOT_PUBLISHABLE, "题目未上传有效测试数据，无法发布");
        }
        if ("spj".equals(config.get("checkerType")) && (!(config.get("spj") instanceof Map<?, ?> spj)
                || !(spj.get("sourceCode") instanceof String code) || code.isBlank())) {
            throw new ApiException(ErrorCode.PROBLEM_NOT_PUBLISHABLE, "未配置特殊判题程序，无法发布");
        }
    }

    private ProblemEntity requireOwned(Long userId, boolean canManageAll, Integer id) {
        ProblemEntity p = lockedProblem(id);
        if (p == null) throw ApiException.notFound("题目不存在");
        if (!canManageAll && !ownedBy(p, userId)) {
            throw ApiException.forbidden("只能管理自己创建的题目");
        }
        return p;
    }

    private String str(java.util.Map<String, Object> m, String k, String def) {
        Object v = m.get(k);
        return v == null ? def : String.valueOf(v);
    }

    private boolean isPublicAsset(ProblemEntity p) {
        return "public".equals(currentAssetScope(p)) || "public".equals(p.getVisibility());
    }

    private boolean ownedBy(ProblemEntity p, Long userId) {
        if (userId == null) return false;
        if (p.getOwnerId() != null) return p.getOwnerId().equals(userId);
        return p.getCreatorId() != null && p.getCreatorId().equals(userId);
    }

    private String currentKind(ProblemEntity p) {
        return normalizedProblemKind(p.getKind());
    }

    private String currentOwnerType(ProblemEntity p) {
        if ("admin".equalsIgnoreCase(p.getOwnerType())) return "admin";
        return "teacher";
    }

    private String currentAssetScope(ProblemEntity p) {
        String fallback = "public".equals(p.getVisibility()) ? "public" : "personal";
        return normalizedAssetScope(p.getAssetScope(), fallback);
    }

    private String currentReviewStatus(ProblemEntity p) {
        return normalizedReviewStatus(p.getReviewStatus());
    }

    private String normalizedProblemKind(String raw) {
        return "context".equalsIgnoreCase(raw) ? "context" : "asset";
    }

    private String normalizedProblemType(String raw) {
        String value = raw == null ? "program" : raw.trim().toLowerCase();
        if (!Set.of("program", "function", "blank").contains(value)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "题目类型不合法");
        }
        return value;
    }

    private String normalizedPracticeMode(String raw) {
        String value = raw == null ? "acm" : raw.trim().toLowerCase();
        if ("ioi".equals(value)) value = "oi";
        if (!Set.of("acm", "oi").contains(value)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "判分模式不合法");
        }
        return value;
    }

    private String normalizedAssetScope(String raw, String fallback) {
        if ("public".equalsIgnoreCase(raw)) return "public";
        if ("personal".equalsIgnoreCase(raw)) return "personal";
        return fallback;
    }

    private String normalizedReviewStatus(String raw) {
        if ("pending".equalsIgnoreCase(raw)) return "pending";
        if ("approved".equalsIgnoreCase(raw)) return "approved";
        if ("rejected".equalsIgnoreCase(raw)) return "rejected";
        return "none";
    }

    private String normalizeManageScope(String raw) {
        if ("teacher".equalsIgnoreCase(raw)) return "teacher";
        if ("admin".equalsIgnoreCase(raw)) return "admin";
        return null;
    }

    private String resolveOwnerTypeForCreate(List<String> roles, String manageScopeRaw) {
        String manageScope = normalizeManageScope(manageScopeRaw);
        Set<String> normalizedRoles = new HashSet<>();
        if (roles != null) {
            for (String role : roles) {
                normalizedRoles.add(role == null ? "" : role.trim().toLowerCase());
            }
        }
        if (manageScope != null) {
            if ("teacher".equals(manageScope) && (normalizedRoles.contains("teacher") || normalizedRoles.contains("super"))) {
                return "teacher";
            }
            if ("admin".equals(manageScope) && (normalizedRoles.contains("admin") || normalizedRoles.contains("super"))) {
                return "admin";
            }
            throw ApiException.forbidden("当前身份不能在该管理域创建题目");
        }
        boolean teacher = normalizedRoles.contains("teacher");
        boolean admin = normalizedRoles.contains("admin");
        boolean superRole = normalizedRoles.contains("super");
        if (teacher && !admin && !superRole) return "teacher";
        if (admin && !teacher && !superRole) return "admin";
        throw new ApiException(ErrorCode.VALIDATION_FAILED, "请明确题目创建归属域 manageScope");
    }

    private String resolveVisibility(String kind, String ownerType, String assetScope, String sourceContextType,
                                     String courseId) {
        if ("asset".equals(kind)) {
            if ("public".equals(assetScope)) return "public";
            if (courseId != null && !courseId.isBlank()) return "course";
            return "admin".equals(ownerType) ? "private" : "course";
        }
        if ("course".equals(sourceContextType)) return "course";
        if ("contest".equals(sourceContextType) || "practice".equals(sourceContextType)) return "contest"; // 练习克隆题与比赛同语义：活动题，对外靠 context 访问
        return "private";
    }

    public static void applyPublicAssetClause(LambdaQueryWrapper<ProblemEntity> wrapper) {
        wrapper.and(x -> x.eq(ProblemEntity::getAssetScope, "public")
                .or(y -> y.isNull(ProblemEntity::getAssetScope)
                        .eq(ProblemEntity::getVisibility, "public")));
    }

    private String blankToNull(String raw) {
        return raw == null || raw.isBlank() ? null : raw;
    }

    private Integer intObject(Object value) {
        if (value instanceof Number n) return n.intValue();
        if (value == null) return null;
        try {
            return Integer.parseInt(String.valueOf(value));
        } catch (NumberFormatException ignore) {
            return null;
        }
    }

    private void enrichOwnerDisplay(List<ProblemView> views) {
        if (views == null || views.isEmpty()) return;
        Set<Long> ownerIds = new HashSet<>();
        for (ProblemView view : views) {
            Long ownerId = parseLong(view.getOwnerId());
            if (ownerId != null) ownerIds.add(ownerId);
        }
        if (ownerIds.isEmpty()) return;
        Map<Long, UserEntity> owners = new HashMap<>();
        for (UserEntity user : userMapper.selectBatchIds(ownerIds)) {
            if (user != null && user.getId() != null) {
                owners.put(user.getId(), user);
            }
        }
        for (ProblemView view : views) {
            UserEntity owner = owners.get(parseLong(view.getOwnerId()));
            if (owner == null) continue;
            view.setOwnerUsername(owner.getUsername());
            view.setOwnerRealName(owner.getRealName());
        }
    }

    private void enrichOwnerDisplay(ProblemView view) {
        if (view == null) return;
        enrichOwnerDisplay(List.of(view));
    }

    /**
     * 管理端 context 题补充来源信息：原比赛/课程活动标题（sourceTitle），
     * 课程题额外补跳转所需 courseId/assignmentId（assignments.activity_id 关联课程活动）。
     */
    private void enrichContextSource(List<ProblemView> views) {
        if (views == null || views.isEmpty()) return;
        List<ProblemView> ctx = views.stream().filter(v -> "context".equals(v.getKind())).toList();
        if (ctx.isEmpty()) return;
        List<String> contextIds = ctx.stream().map(ProblemView::getSourceContextId)
                .filter(Objects::nonNull).distinct().toList();
        if (contextIds.isEmpty()) return;
        Map<String, String[]> byId = new HashMap<>(); // id -> [title, origin]
        try {
            jdbcTemplate.query("SELECT id::text, title, origin FROM contests WHERE id IN ("
                            + String.join(",", Collections.nCopies(contextIds.size(), "?")) + ")",
                    (org.springframework.jdbc.core.RowCallbackHandler) rs ->
                            byId.put(rs.getString(1), new String[]{rs.getString(2), rs.getString(3)}),
                    contextIds.toArray());
        } catch (Exception ignored) {
            // 来源表不可达时仅缺标题，不影响列表
        }
        Set<String> courseActivityIds = byId.entrySet().stream()
                .filter(e -> "course".equals(e.getValue()[1]))
                .map(Map.Entry::getKey)
                .collect(Collectors.toSet());
        Map<String, String[]> assignByActivity = new HashMap<>(); // activityId -> [assignmentId, courseId]
        if (!courseActivityIds.isEmpty()) {
            try {
                jdbcTemplate.query("SELECT id::text, course_id::text, activity_id FROM assignments WHERE activity_id IN ("
                                + String.join(",", Collections.nCopies(courseActivityIds.size(), "?")) + ")",
                        (org.springframework.jdbc.core.RowCallbackHandler) rs ->
                                assignByActivity.put(rs.getString(3), new String[]{rs.getString(1), rs.getString(2)}),
                        courseActivityIds.toArray());
            } catch (Exception ignored) {
            }
        }
        for (ProblemView v : ctx) {
            String cid = v.getSourceContextId();
            if (cid == null) continue;
            String[] src = byId.get(cid);
            if (src != null && src[0] != null) v.setSourceTitle(src[0]);
            String[] a = assignByActivity.get(cid);
            if (a != null) {
                v.setSourceAssignmentId(a[0]);
                v.setSourceCourseId(a[1]);
            }
        }
    }

    private Long parseLong(String raw) {
        if (raw == null || raw.isBlank()) return null;
        try {
            return Long.parseLong(raw);
        } catch (NumberFormatException ignore) {
            return null;
        }
    }
}
