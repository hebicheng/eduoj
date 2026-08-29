package com.eduoj.contest.practice;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.contest.entity.ContestEntity;
import com.eduoj.contest.entity.ContextProblemEntity;
import com.eduoj.contest.entity.ContestRegistrationEntity;
import com.eduoj.contest.mapper.ContestRegistrationMapper;
import com.eduoj.contest.mapper.ContextProblemMapper;
import com.eduoj.contest.service.ContestAccess;
import com.eduoj.contest.service.ContestService;
import com.eduoj.favorite.service.FavoriteService;
import com.eduoj.problem.entity.ProblemEntity;
import com.eduoj.problem.mapper.ProblemMapper;
import com.eduoj.problem.service.ContestProblemScoreSyncService;
import com.eduoj.submission.entity.SubmissionEntity;
import com.eduoj.submission.mapper.SubmissionMapper;
import com.eduoj.user.entity.UserEntity;
import com.eduoj.user.mapper.UserMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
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
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * 练习服务（docs/23）。
 *
 * <p>业务壳层：练习记录 = contests 表 origin='practice' 的行，底层复用比赛引擎
 * （contests/context_problems/problems/判题链路），但无时间约束、无竞争规则。
 * 进度与简单榜从 submissions（contextType=practice + contextId=练习 id）现算，
 * 不写比赛物化表（contest_standing_row）。
 */
@Service
@RequiredArgsConstructor
public class PracticeService {

    public static final String ORIGIN = "practice";

    private final com.eduoj.contest.mapper.ContestMapper contestMapper;
    private final ContextProblemMapper contextProblemMapper;
    private final ProblemMapper problemMapper;
    private final SubmissionMapper submissionMapper;
    private final UserMapper userMapper;
    private final FavoriteService favoriteService;
    private final ContestProblemScoreSyncService contestProblemScoreSyncService;
    private final ContestService contestService;
    private final ContestRegistrationMapper contestRegistrationMapper;
    private final JdbcTemplate jdbcTemplate;
    private final com.eduoj.contest.cache.PracticeProgressCache practiceProgressCache;
    private final com.eduoj.contest.service.ContestAuditService contestAuditService;
    private final com.eduoj.infra.notification.mapper.AnnouncementMapper announcementMapper;
    private final com.eduoj.contest.mapper.ContestClarificationMapper clarificationMapper;

    public record PracticePageResult(List<PracticeListItemView> items, long total,
                                     int pageNo, int pageSize, Map<String, Long> counts) {}

    // ── 状态派生（docs/23 §3.1）：常开=open；可选时间窗才出现 waiting/ended ──

    public static String deriveStatus(ContestEntity entity) {
        String lifecycle = entity.getLifecycleStatus();
        if ("archived".equals(lifecycle)) return "archived";
        OffsetDateTime now = OffsetDateTime.now();
        if (entity.getStartAt() != null && now.isBefore(entity.getStartAt())) return "waiting";
        if (entity.getEndAt() != null && !now.isBefore(entity.getEndAt())) return "ended";
        return "open";
    }

    // ── 列表 ──

    public PracticePageResult list(Long userId, boolean canManageAll, String owner, String scope,
                                   String status, Boolean participated, Boolean favorited, String keyword,
                                   String difficulty, Integer pageNo, Integer pageSize) {
        LambdaQueryWrapper<ContestEntity> query = Wrappers.lambdaQuery(ContestEntity.class)
                .eq(ContestEntity::getOrigin, ORIGIN);
        boolean manageScope = scope != null && "manage".equalsIgnoreCase(scope.trim());
        boolean mineOwner = "mine".equals(owner);
        if (manageScope || mineOwner) {
            if (userId == null) throw ApiException.unauthorized();
            query.eq(ContestEntity::getCreatorId, userId);
        } else if (!canManageAll) {
            if (userId == null) {
                query.ne(ContestEntity::getVisibility, "private");
            } else {
                query.and(w -> w.ne(ContestEntity::getVisibility, "private")
                        .or().eq(ContestEntity::getCreatorId, userId));
            }
        }
        if (Boolean.TRUE.equals(participated)) {
            if (userId == null) throw ApiException.unauthorized();
            List<String> mineIds = practicedContextIds(userId);
            if (mineIds.isEmpty()) {
                return new PracticePageResult(List.of(), 0L, safePage(pageNo), safeSize(pageSize),
                        Map.of("all", 0L, "open", 0L, "waiting", 0L, "ended", 0L, "archived", 0L));
            }
            query.in(ContestEntity::getId, mineIds);
        }
        if (Boolean.TRUE.equals(favorited)) {
            if (userId == null) throw ApiException.unauthorized();
            List<String> allVisible = contestMapper.selectList(visibleBase(canManageAll, userId).select(ContestEntity::getId))
                    .stream().map(ContestEntity::getId).toList();
            Set<String> favIds = allVisible.isEmpty() ? Set.of()
                    : favoriteService.favoritedIds(userId, "practice", allVisible);
            if (favIds.isEmpty()) {
                return new PracticePageResult(List.of(), 0L, safePage(pageNo), safeSize(pageSize),
                        Map.of("all", 0L, "open", 0L, "waiting", 0L, "ended", 0L, "archived", 0L));
            }
            query.in(ContestEntity::getId, favIds);
        }
        applyStatusFilter(query, status);
        if (keyword != null && !keyword.isBlank()) {
            query.like(ContestEntity::getTitle, keyword.trim());
        }
        // 难度筛选（docs/23 §6.2）：easy=1 / mid=2 / hard=3，匹配 contests.difficulty_level
        if (difficulty != null && !difficulty.isBlank()) {
            Integer level = switch (difficulty.trim().toLowerCase(Locale.ROOT)) {
                case "easy" -> 1;
                case "mid" -> 2;
                case "hard" -> 3;
                default -> null;
            };
            if (level != null) {
                query.eq(ContestEntity::getDifficultyLevel, level);
            }
        }
        Long total = contestMapper.selectCount(query);
        query.orderByDesc(ContestEntity::getPinned).orderByDesc(ContestEntity::getCreatedAt);
        int page = safePage(pageNo);
        int size = safeSize(pageSize);
        query.last("LIMIT " + size + " OFFSET " + ((long) (page - 1) * size));
        List<ContestEntity> entities = contestMapper.selectList(query);
        List<PracticeListItemView> items = toListItems(entities, userId, canManageAll);
        Map<String, Long> counts = counts(canManageAll, userId, manageScope || mineOwner);
        return new PracticePageResult(items, total, page, size, counts);
    }

    private void applyStatusFilter(LambdaQueryWrapper<ContestEntity> query, String status) {
        String st = status == null ? "all" : status.trim().toLowerCase(Locale.ROOT);
        OffsetDateTime now = OffsetDateTime.now();
        switch (st) {
            case "archived" -> query.eq(ContestEntity::getLifecycleStatus, "archived");
            case "waiting" -> query.ne(ContestEntity::getLifecycleStatus, "archived")
                    .isNotNull(ContestEntity::getStartAt).gt(ContestEntity::getStartAt, now);
            case "ended" -> query.ne(ContestEntity::getLifecycleStatus, "archived")
                    .isNotNull(ContestEntity::getEndAt).le(ContestEntity::getEndAt, now);
            case "notopen" -> query.ne(ContestEntity::getLifecycleStatus, "archived")
                    // 未开放 = 当前不在开放窗口内（waiting ∪ ended），管理端"未开放"tab 口径
                    .and(w -> w.isNotNull(ContestEntity::getStartAt).gt(ContestEntity::getStartAt, now)
                            .or().isNotNull(ContestEntity::getEndAt).le(ContestEntity::getEndAt, now));
            case "open" -> query.ne(ContestEntity::getLifecycleStatus, "archived")
                    .and(w -> w.isNull(ContestEntity::getStartAt).or().le(ContestEntity::getStartAt, now))
                    .and(w -> w.isNull(ContestEntity::getEndAt).or().gt(ContestEntity::getEndAt, now));
            default -> query.ne(ContestEntity::getLifecycleStatus, "archived");
        }
    }

    private Map<String, Long> counts(boolean canManageAll, Long userId, boolean mineOnly) {
        OffsetDateTime now = OffsetDateTime.now();
        LambdaQueryWrapper<ContestEntity> archived = scopedBase(canManageAll, userId, mineOnly)
                .eq(ContestEntity::getLifecycleStatus, "archived");
        LambdaQueryWrapper<ContestEntity> nonArchived = scopedBase(canManageAll, userId, mineOnly)
                .ne(ContestEntity::getLifecycleStatus, "archived");
        LambdaQueryWrapper<ContestEntity> open = scopedBase(canManageAll, userId, mineOnly)
                .ne(ContestEntity::getLifecycleStatus, "archived")
                .and(w -> w.isNull(ContestEntity::getStartAt).or().le(ContestEntity::getStartAt, now))
                .and(w -> w.isNull(ContestEntity::getEndAt).or().gt(ContestEntity::getEndAt, now));
        // 未开放 = 当前不在开放窗口内（waiting ∪ ended），与 applyStatusFilter('notopen') 同口径
        LambdaQueryWrapper<ContestEntity> notOpen = scopedBase(canManageAll, userId, mineOnly)
                .ne(ContestEntity::getLifecycleStatus, "archived")
                .and(w -> w.isNotNull(ContestEntity::getStartAt).gt(ContestEntity::getStartAt, now)
                        .or().isNotNull(ContestEntity::getEndAt).le(ContestEntity::getEndAt, now));
        long all = contestMapper.selectCount(nonArchived);
        long openCount = contestMapper.selectCount(open);
        long notOpenCount = contestMapper.selectCount(notOpen);
        long archivedCount = contestMapper.selectCount(archived);
        Map<String, Long> out = new LinkedHashMap<>();
        out.put("all", all);
        out.put("open", openCount);
        out.put("waiting", notOpenCount); // 管理端未开放 tab 计数（waiting∪ended）
        out.put("ended", notOpenCount);   // 兼容字段：前端第三 tab 使用
        out.put("archived", archivedCount);
        return out;
    }

    /** 我的/超管范围 base（docs/23 §7）：mineOnly 时限定 creatorId=当前用户，KPI 与列表同口径。 */
    private LambdaQueryWrapper<ContestEntity> scopedBase(boolean canManageAll, Long userId, boolean mineOnly) {
        LambdaQueryWrapper<ContestEntity> base = visibleBase(canManageAll, userId);
        if (mineOnly) {
            base.eq(ContestEntity::getCreatorId, userId);
        }
        return base;
    }

    /** 可见性 base（docs/23 §3.1）：origin=practice + 按可见性过滤；不含状态条件。 */
    private LambdaQueryWrapper<ContestEntity> visibleBase(boolean canManageAll, Long userId) {
        LambdaQueryWrapper<ContestEntity> base = Wrappers.lambdaQuery(ContestEntity.class)
                .eq(ContestEntity::getOrigin, ORIGIN);
        if (!canManageAll) {
            if (userId == null) {
                base.ne(ContestEntity::getVisibility, "private");
            } else {
                base.and(w -> w.ne(ContestEntity::getVisibility, "private").or().eq(ContestEntity::getCreatorId, userId));
            }
        }
        return base;
    }

    private List<PracticeListItemView> toListItems(List<ContestEntity> entities, Long userId, boolean canManageAll) {
        if (entities.isEmpty()) return List.of();
        List<String> ids = entities.stream().map(ContestEntity::getId).toList();
        Map<String, Integer> problemCounts = countProblemsByContext(ids);
        Set<String> favorited = userId == null ? Set.of() : favoriteService.favoritedIds(userId, "practice", problemCounts.keySet());
        Map<String, int[]> progress = progressForUser(userId, ids, problemCounts);
        Map<String, Integer> participants = countParticipantsByContexts(ids);
        // 当前用户已参加的练习集合（official 报名；游客不查）
        Set<String> joinedIds = userId == null ? Set.of()
                : contestRegistrationMapper.selectList(Wrappers.lambdaQuery(ContestRegistrationEntity.class)
                                .select(ContestRegistrationEntity::getContestId)
                                .in(ContestRegistrationEntity::getContestId, ids)
                                .eq(ContestRegistrationEntity::getUserId, userId)
                                .eq(ContestRegistrationEntity::getVirtual, false))
                        .stream().map(ContestRegistrationEntity::getContestId).filter(Objects::nonNull).collect(Collectors.toSet());
        Set<Long> creatorIds = entities.stream().map(ContestEntity::getCreatorId).filter(Objects::nonNull).collect(Collectors.toSet());
        Map<Long, String> creatorNames = creatorIds.isEmpty() ? Map.of() : userMapper.selectBatchIds(creatorIds).stream()
                .collect(Collectors.toMap(UserEntity::getId, PracticeService::displayName, (a, b) -> a));
        return entities.stream().map(e -> {
            int[] p = progress.getOrDefault(e.getId(), new int[]{0, 0});
            return PracticeListItemView.builder()
                    .id(e.getId())
                    .title(e.getTitle())
                    .tagline(e.getTagline())
                    .difficultyHint(toDifficultyHint(e))
                    .visibility(e.getVisibility())
                    .passwordRequired("password".equals(e.getVisibility()) && hasPassword(e))
                    .status(deriveStatus(e))
                    .startAt(toIso(e.getStartAt()))
                    .endAt(toIso(e.getEndAt()))
                    .participants(participants.getOrDefault(e.getId(), 0))
                    .problemCount(problemCounts.getOrDefault(e.getId(), 0))
                    .favorited(favorited.contains(e.getId()))
                    .solved(p[0])
                    .total(p[1])
                    .joined(userId == null ? null : joinedIds.contains(e.getId()))
                    .canManage(userId != null && ContestAccess.isManager(userId, canManageAll, e))
                    .creatorName(e.getCreatorId() == null ? null : creatorNames.get(e.getCreatorId()))
                    .createdAt(toIso(e.getCreatedAt()))
                    .build();
        }).toList();
    }

    /** 批量实时参与人数（与详情 countOfficialParticipants 同一口径：registration 表 virtual=false 计数）。 */
    private Map<String, Integer> countParticipantsByContexts(List<String> contextIds) {
        if (contextIds.isEmpty()) return Map.of();
        StringBuilder sql = new StringBuilder(
                "SELECT contest_id, COUNT(*) FROM contest_registrations WHERE virtual = false AND contest_id IN (");
        for (int i = 0; i < contextIds.size(); i++) sql.append(i == 0 ? "?" : ",?");
        sql.append(") GROUP BY contest_id");
        Map<String, Integer> out = new HashMap<>();
        jdbcTemplate.query(sql.toString(), contextIds.toArray(), rs -> {
            String contestId = rs.getString("contest_id");
            if (contestId != null) out.put(contestId, rs.getInt(2));
        });
        return out;
    }

    private static String displayName(UserEntity u) {
        if (u == null) return null;
        String real = u.getRealName();
        if (real != null && !real.isBlank()) return real;
        return u.getUsername();
    }

    private Map<String, Integer> countProblemsByContext(List<String> contextIds) {
        if (contextIds.isEmpty()) return Map.of();
        return contextProblemMapper.selectList(Wrappers.lambdaQuery(ContextProblemEntity.class)
                        .eq(ContextProblemEntity::getContextType, ORIGIN)
                        .in(ContextProblemEntity::getContextId, contextIds))
                .stream().filter(r -> r.getContextId() != null)
                .collect(Collectors.groupingBy(ContextProblemEntity::getContextId, Collectors.summingInt(r -> 1)));
    }

    // ── 详情 ──

    public PracticeView get(Long userId, boolean canManageAll, String id) {
        ContestEntity practice = mustPractice(id);
        boolean isManager = ContestAccess.isManager(userId, canManageAll, practice);
        boolean canView = isManager || !"private".equals(practice.getVisibility());
        if (!canView) throw ApiException.notFound("练习不存在");
        long problemCountLong = contextProblemMapper.selectCount(Wrappers.lambdaQuery(ContextProblemEntity.class)
                .eq(ContextProblemEntity::getContextType, ORIGIN)
                .eq(ContextProblemEntity::getContextId, id));
        int problemCount = (int) problemCountLong;
        List<PracticeProblemItemView> problems = isManager || !"waiting".equals(deriveStatus(practice))
                ? listProblems(userId, canManageAll, id)
                : List.of();
        int[] p = progressForUser(userId, List.of(id), Map.of(id, problemCount)).getOrDefault(id, new int[]{0, 0});
        boolean favorited = userId != null && favoriteService.isFavorite(userId, "practice", id);
        boolean joined = userId != null && findRegistration(id, userId, false) != null;
        // 可提交口径与做题页门禁一致：管理员验题不受限；普通用户需已加入且练习开放中
        String status = deriveStatus(practice);
        boolean canSubmit = isManager || (joined && !"waiting".equals(status) && !"ended".equals(status));
        return PracticeView.builder()
                .id(practice.getId())
                .title(practice.getTitle())
                .description(practice.getDescription())
                .tagline(practice.getTagline())
                .difficultyHint(toDifficultyHint(practice))
                .creatorId(practice.getCreatorId() == null ? null : String.valueOf(practice.getCreatorId()))
                .visibility(practice.getVisibility())
                .hasPassword(hasPassword(practice))
                .passwordRequired("password".equals(practice.getVisibility()) && hasPassword(practice))
                .status(deriveStatus(practice))
                .startAt(toIso(practice.getStartAt()))
                .endAt(toIso(practice.getEndAt()))
                .participants(countOfficialParticipants(id))
                .problemCount(problemCount)
                .problems(problems)
                .favorited(favorited)
                .joined(userId == null ? null : joined)
                .showLeaderboard(configBool(practice, "showLeaderboard"))
                .showSubmissions(configBoolDefault(practice, "showSubmissions", true))
                .clarificationEnabled(interactionBool(practice, "clarificationEnabled", false))
                .problemDiscussionEnabled(interactionBool(practice, "problemDiscussionEnabled", false))
                .competitive(practice.getCompetitiveConfig() == null ? Map.of() : practice.getCompetitiveConfig())
                .access(PracticeView.AccessFlags.builder()
                        .canViewContent(canView)
                        .canViewProblems(canView)
                        .canSubmit(canSubmit)
                        .canManage(isManager)
                        .build())
                .solved(p[0])
                .total(p[1])
                .createdAt(toIso(practice.getCreatedAt()))
                .updatedAt(toIso(practice.getUpdatedAt()))
                .build();
    }

    // ── 创建 / 更新 / 删除 ──

    @Transactional
    public PracticeView create(Long userId, Map<String, Object> payload) {
        if (userId == null) throw ApiException.unauthorized();
        ContestEntity entity = new ContestEntity();
        entity.setId(newPracticeId());
        entity.setCreatorId(userId);
        entity.setOrigin(ORIGIN);
        entity.setLifecycleStatus("open");
        entity.setFormat("ACM"); // 练习统一二值计分
        entity.setParticipants(0);
        entity.setFrozen(false);
        entity.setExamMode(false);
        entity.setAllowVirtual(false);
        entity.setRated(false);
        applyEditableFields(entity, payload, true);
        // 练习开放时间对齐比赛：必填（DB contests.start_at/end_at 为 NOT NULL 且业务要求显式时间窗）。
        if (entity.getStartAt() == null || entity.getEndAt() == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "练习开放时间为必填项");
        }
        contestMapper.insert(entity);
        contestAuditService.record(userId, entity.getId(), "create", Map.of("title", entity.getTitle()));
        return get(userId, false, entity.getId());
    }

    @Transactional
    public PracticeView update(Long userId, boolean canManageAll, String id, Map<String, Object> patch) {
        ContestEntity practice = mustPractice(id);
        ContestAccess.ensureManage(userId, canManageAll, practice);
        applyEditableFields(practice, patch, false);
        contestMapper.updateById(practice);
        contestAuditService.record(userId, id, "update", Map.of("title", practice.getTitle()));
        return get(userId, canManageAll, id);
    }

    @Transactional
    public void delete(Long userId, boolean canManageAll, String id) {
        ContestEntity practice = mustPractice(id);
        ContestAccess.ensureManage(userId, canManageAll, practice);
        contestAuditService.record(userId, id, "delete", Map.of("title", practice.getTitle()));
        List<ContextProblemEntity> refs = refsOf(id);
        List<Integer> problemIds = refs.stream().map(ContextProblemEntity::getProblemId).filter(Objects::nonNull).toList();
        for (ContextProblemEntity ref : refs) {
            contextProblemMapper.deleteById(ref.getId());
        }
        if (!problemIds.isEmpty()) {
            problemMapper.deleteBatchIds(problemIds);
        }
        // 级联清理（对齐比赛 ContestService.delete）：报名 / 提交 / 公告 / 答疑，防孤儿数据
        contestRegistrationMapper.delete(Wrappers.lambdaQuery(ContestRegistrationEntity.class)
                .eq(ContestRegistrationEntity::getContestId, id));
        jdbcTemplate.update("DELETE FROM submissions WHERE context_type = 'practice' AND context_id = ?", id);
        announcementMapper.delete(Wrappers.lambdaQuery(com.eduoj.infra.notification.entity.AnnouncementEntity.class)
                .eq(com.eduoj.infra.notification.entity.AnnouncementEntity::getScope, "contest")
                .eq(com.eduoj.infra.notification.entity.AnnouncementEntity::getTargetId, id));
        clarificationMapper.delete(Wrappers.lambdaQuery(com.eduoj.contest.entity.ContestClarificationEntity.class)
                .eq(com.eduoj.contest.entity.ContestClarificationEntity::getContestId, id));
        practiceProgressCache.evictStanding(id);
        contestMapper.deleteById(id);
    }

    private void applyEditableFields(ContestEntity practice, Map<String, Object> payload, boolean creating) {
        practice.setTitle(str(payload, "title", creating ? "新建练习" : practice.getTitle()));
        practice.setDescription(str(payload, "description", creating ? "" : practice.getDescription()));
        practice.setTagline(str(payload, "tagline", practice.getTagline()));
        if (payload.containsKey("difficultyHint") && payload.get("difficultyHint") instanceof Map<?, ?> m) {
            practice.setDifficultyLevel(intOrNull(m.get("level")));
            practice.setDifficultyText(m.get("text") == null ? null : String.valueOf(m.get("text")));
        }
        String visibility = str(payload, "visibility", creating ? "public" : practice.getVisibility());
        if (visibility != null && !Set.of("public", "password", "private").contains(visibility.trim().toLowerCase(Locale.ROOT))) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "练习可见性不合法");
        }
        practice.setVisibility(visibility == null ? practice.getVisibility() : visibility.trim().toLowerCase(Locale.ROOT));
        if (payload.containsKey("password")) {
            String raw = str(payload, "password", "");
            if ("password".equals(practice.getVisibility())) {
                if (raw != null && !raw.isBlank() && !raw.startsWith("$") && !raw.startsWith("{")) {
                    practice.setPassword(raw.trim());
                } else if (raw == null || raw.isBlank()) {
                    throw new ApiException(ErrorCode.VALIDATION_FAILED, "口令练习必须设置访问口令");
                }
            } else {
                practice.setPassword(null);
            }
        } else if (creating && "password".equals(practice.getVisibility())) {
            String raw = str(payload, "password", "");
            if (raw == null || raw.isBlank()) {
                throw new ApiException(ErrorCode.VALIDATION_FAILED, "口令练习必须设置访问口令");
            }
            practice.setPassword(raw.trim());
        }
        // 可选开放时间窗（null=常开）
        if (payload.containsKey("startAt") || creating) {
            practice.setStartAt(parseTime(payload.get("startAt"), null));
        }
        if (payload.containsKey("endAt") || creating) {
            practice.setEndAt(parseTime(payload.get("endAt"), null));
        }
        if (practice.getStartAt() != null && practice.getEndAt() != null && !practice.getEndAt().isAfter(practice.getStartAt())) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "结束时间必须晚于开始时间");
        }
        // 练习配置（competitiveConfig）
        Map<String, Object> cfg = practice.getCompetitiveConfig() == null
                ? new LinkedHashMap<>() : new LinkedHashMap<>(practice.getCompetitiveConfig());
        if (payload.containsKey("showLeaderboard")) cfg.put("showLeaderboard", bool(payload.get("showLeaderboard"), false));
        if (payload.containsKey("showSubmissions")) cfg.put("showSubmissions", bool(payload.get("showSubmissions"), true));
        if (payload.get("interaction") instanceof Map<?, ?> rawInteraction) {
            Map<String, Object> interaction = new LinkedHashMap<>();
            for (Map.Entry<?, ?> e : rawInteraction.entrySet()) {
                if (e.getKey() != null) interaction.put(String.valueOf(e.getKey()), e.getValue());
            }
            cfg.put("interaction", interaction);
        }
        practice.setCompetitiveConfig(cfg);
    }

    // ── 题单维护 ──

    public List<PracticeProblemItemView> listProblems(Long userId, boolean canManageAll, String id) {
        ContestEntity practice = mustPractice(id);
        boolean isManager = ContestAccess.isManager(userId, canManageAll, practice);
        if (!isManager && "private".equals(practice.getVisibility())) throw ApiException.notFound("练习不存在");
        // 未开放期：与详情 get() 一致，普通用户看不到题单（管理端验题不受限）
        if (!isManager && "waiting".equals(deriveStatus(practice))) return List.of();
        List<ContextProblemEntity> refs = refsOf(id).stream()
                // 未放出的题普通用户不可见（docs/23 题单 released 开关；管理端可预览全量）
                .filter(r -> isManager || Boolean.TRUE.equals(r.getReleased()))
                .toList();
        if (refs.isEmpty()) return List.of();
        List<Integer> ids = refs.stream().map(ContextProblemEntity::getProblemId).filter(Objects::nonNull).toList();
        Map<Integer, ProblemEntity> problems = problemMapper.selectBatchIds(ids).stream()
                .collect(Collectors.toMap(ProblemEntity::getId, Function.identity()));
        List<SubmissionEntity> subs = officialSubmissions(id);
        // 我的状态（myStatus/我的提交次数）：管理员把自己的 admin_test 验题提交并入，
        // 使题单反映管理员的实际做题状态；通过率/提交数统计仍只按 official（不被验题污染）。
        List<SubmissionEntity> mineRows = userId == null ? List.of()
                : subs.stream().filter(s -> Objects.equals(userId, s.getUserId())).toList();
        if (isManager && userId != null) {
            List<SubmissionEntity> ownTests = adminTestSubmissions(id, userId);
            if (!ownTests.isEmpty()) {
                mineRows = Stream.concat(mineRows.stream(), ownTests.stream()).toList();
            }
        }
        Map<Integer, List<SubmissionEntity>> byProblem = subs.stream()
                .filter(s -> s.getProblemId() != null)
                .collect(Collectors.groupingBy(SubmissionEntity::getProblemId));
        List<PracticeProblemItemView> result = new ArrayList<>();
        for (ContextProblemEntity ref : refs) {
            List<SubmissionEntity> mine = mineRows.stream()
                    .filter(s -> Objects.equals(ref.getProblemId(), s.getProblemId()))
                    .toList();
            result.add(toProblemItem(ref, problems.get(ref.getProblemId()),
                    byProblem.getOrDefault(ref.getProblemId(), List.of()), mine));
        }
        return result;
    }

    private PracticeProblemItemView toProblemItem(ContextProblemEntity ref, ProblemEntity problem,
                                                  List<SubmissionEntity> rows, List<SubmissionEntity> mine) {
        Set<Long> attemptedUsers = rows.stream().map(SubmissionEntity::getUserId).filter(Objects::nonNull).collect(Collectors.toSet());
        Set<Long> acceptedUsers = rows.stream().filter(PracticeService::accepted).map(SubmissionEntity::getUserId).filter(Objects::nonNull).collect(Collectors.toSet());
        boolean solved = mine.stream().anyMatch(PracticeService::accepted);
        boolean partial = !solved && mine.stream().map(SubmissionEntity::getScore).filter(Objects::nonNull).anyMatch(s -> s > 0);
        String solvedAt = mine.stream().filter(PracticeService::accepted)
                .map(SubmissionEntity::getSubmittedAt).filter(Objects::nonNull)
                .min(Comparator.naturalOrder()).map(Object::toString).orElse(null);
        return PracticeProblemItemView.builder()
                .label(ref.getLabel())
                .problemId(problem == null ? String.valueOf(ref.getProblemId()) : "P" + problem.getId())
                .title(problem == null ? null : problem.getTitle())
                .aliasTitle(ref.getAliasTitle())
                .released(Boolean.TRUE.equals(ref.getReleased()))
                .score(ref.getScore())
                .originProblemId(problem == null ? null : problem.getOriginProblemId())
                .submissionCount(rows.size())
                .attemptedUserCount(attemptedUsers.size())
                .acceptedUserCount(acceptedUsers.size())
                .acceptedRate(attemptedUsers.isEmpty() ? 0 : Math.round(acceptedUsers.size() * 100f / attemptedUsers.size()))
                .myStatus(solved ? "accepted" : partial ? "partial" : mine.isEmpty() ? "not_started" : "tried")
                .mySubmissionCount(mine.size())
                .mySolvedAt(solvedAt)
                .build();
    }

    /** 从题库导入题目到练习（docs/23 §7）：克隆活动题 + 写 practice 题单引用。 */
    @Transactional
    public PracticeView importFromAsset(Long userId, boolean canManageAll, String id, Map<String, Object> body) {
        ContestEntity practice = mustPractice(id);
        ContestAccess.ensureManage(userId, canManageAll, practice);
        Integer assetProblemId = normalizeProblemId(body.get("assetProblemId"));
        if (assetProblemId == null) throw new ApiException(ErrorCode.VALIDATION_FAILED, "缺少 assetProblemId");
        ProblemEntity source = problemMapper.selectById(assetProblemId);
        if (source == null || !"asset".equals(source.getKind())) throw ApiException.notFound("题库题不存在");
        String label = str(body, "label", nextLabel(id));
        ensureLabelAvailable(id, label, null);
        ProblemEntity cloned = contestService.cloneProblemForContest(source, userId, id);
        cloned.setSourceContextType("practice"); // 练习题 sourceContextType='practice'，与比赛彻底区分（问题模块 contest 过滤天然排除）
        cloned.setOriginProblemId(assetProblemId); // 记录来源题库资产 id，供管理端「已导入」去重
        cloned.setId(allocateProblemId());
        problemMapper.insert(cloned);
        ContextProblemEntity ref = new ContextProblemEntity();
        ref.setId(newRefId());
        ref.setContextType(ORIGIN);
        ref.setContextId(id);
        ref.setProblemId(cloned.getId());
        ref.setLabel(label);
        ref.setAliasTitle(str(body, "aliasTitle", null));
        ref.setReleased(true); // 练习题默认放出（常开无发布态）
        ref.setScore(contestProblemScoreSyncService.deriveScore(cloned));
        ref.setWeight(0);
        ref.setSnapshotTestcaseVersion(cloned.getTestcaseVersion());
        ref.setCreatedBy(userId);
        contextProblemMapper.insert(ref);
        practiceProgressCache.evictStanding(id); // 题目变化，简单榜缓存失效
        return get(userId, canManageAll, id);
    }

    @Transactional
    public PracticeView removeProblem(Long userId, boolean canManageAll, String id, Integer problemId) {
        ContestEntity practice = mustPractice(id);
        ContestAccess.ensureManage(userId, canManageAll, practice);
        ContextProblemEntity ref = contextProblemMapper.selectOne(Wrappers.lambdaQuery(ContextProblemEntity.class)
                .eq(ContextProblemEntity::getContextType, ORIGIN)
                .eq(ContextProblemEntity::getContextId, id)
                .eq(ContextProblemEntity::getProblemId, problemId));
        if (ref == null) throw ApiException.notFound("练习题不存在");
        contextProblemMapper.deleteById(ref.getId());
        problemMapper.deleteById(problemId);
        practiceProgressCache.evictStanding(id); // 题目变化，简单榜缓存失效
        return get(userId, canManageAll, id);
    }

    /** 场内直接出题（docs/23 §3.4/§7）：新建活动题 + 写 practice 题单引用。
     *  题实体 sourceContextType='practice'（与比赛/课程彻底区分），
     *  题单归属由 context_problems.context_type='practice' 隔离。 */
    @Transactional
    public PracticeView createPracticeProblem(Long userId, boolean canManageAll, String practiceId, Map<String, Object> body) {
        ContestEntity practice = mustPractice(practiceId);
        ContestAccess.ensureManage(userId, canManageAll, practice);
        String label = str(body, "label", nextLabel(practiceId));
        if (label != null) label = label.trim().toUpperCase(Locale.ROOT);
        ensureLabelAvailable(practiceId, label, null);
        ProblemEntity problem = new ProblemEntity();
        problem.setTitle(str(body, "title", "未命名练习题"));
        String type = str(body, "type", "program");
        if (!Set.of("program", "function", "blank").contains(type)) type = "program";
        problem.setType(type);
        String difficulty = str(body, "difficulty", "mid");
        if (!Set.of("easy", "mid", "hard").contains(difficulty)) difficulty = "mid";
        problem.setDifficulty(difficulty);
        problem.setKind("context");
        problem.setOwnerType("admin");
        problem.setOwnerId(userId);
        problem.setAssetScope(null);
        problem.setStatus("draft");
        problem.setReviewStatus("none");
        problem.setVisibility("contest");
        problem.setCreatorId(userId);
        // 练习题 sourceContextType='practice'，与比赛/课程彻底区分（docs/23 §3.4）
        problem.setSourceContextType("practice");
        problem.setSourceContextId(practiceId);
        problem.setOriginProblemId(null);
        problem.setTagIds(List.of());
        problem.setSource(str(body, "source", "练习内创建"));
        problem.setPracticeMode("acm"); // 练习统一 ACM 二值计分
        problem.setStatement(str(body, "statement", ""));
        problem.setInputDescription(str(body, "inputDescription", ""));
        problem.setOutputDescription(str(body, "outputDescription", ""));
        problem.setSampleInput(str(body, "sampleInput", ""));
        problem.setSampleOutput(str(body, "sampleOutput", ""));
        problem.setSamples(List.of());
        problem.setConstraints(str(body, "constraints", ""));
        Integer timeLimit = intOrNull(body.get("timeLimitMs"));
        problem.setTimeLimitMs(timeLimit == null ? 1000 : timeLimit);
        Integer memoryLimit = intOrNull(body.get("memoryLimitMb"));
        problem.setMemoryLimitMb(memoryLimit == null ? 256 : memoryLimit);
        problem.setTestcaseVersion(1);
        problem.setJudgeConfig(new HashMap<>());
        problem.setId(allocateProblemId());
        problemMapper.insert(problem);

        ContextProblemEntity ref = new ContextProblemEntity();
        ref.setId(newRefId());
        ref.setContextType(ORIGIN);
        ref.setContextId(practiceId);
        ref.setProblemId(problem.getId());
        ref.setLabel(label);
        ref.setAliasTitle(str(body, "aliasTitle", null));
        ref.setReleased(true); // 练习题默认放出（常开无发布态）
        ref.setScore(contestProblemScoreSyncService.deriveScore(problem));
        ref.setWeight(intOrNull(body.get("weight")) == null ? 0 : intOrNull(body.get("weight")));
        ref.setSnapshotTestcaseVersion(problem.getTestcaseVersion());
        ref.setCreatedBy(userId);
        contextProblemMapper.insert(ref);
        practiceProgressCache.evictStanding(practiceId); // 题目变化，简单榜缓存失效
        return get(userId, canManageAll, practiceId);
    }

    /** 场内题引用维护（docs/23 §7）：题号/别名/放出/权重，与比赛 updateContestProblem 对称。 */
    @Transactional
    public PracticeView updatePracticeProblem(Long userId, boolean canManageAll, String practiceId, Integer problemId, Map<String, Object> patch) {
        ContestEntity practice = mustPractice(practiceId);
        ContestAccess.ensureManage(userId, canManageAll, practice);
        ContextProblemEntity ref = contextProblemMapper.selectOne(Wrappers.lambdaQuery(ContextProblemEntity.class)
                .eq(ContextProblemEntity::getContextType, ORIGIN)
                .eq(ContextProblemEntity::getContextId, practiceId)
                .eq(ContextProblemEntity::getProblemId, problemId));
        if (ref == null) throw ApiException.notFound("练习题不存在");
        if (patch.containsKey("label")) {
            String label = str(patch, "label", ref.getLabel());
            if (label != null) label = label.trim().toUpperCase(Locale.ROOT);
            ensureLabelAvailable(practiceId, label, problemId);
            ref.setLabel(label);
        }
        if (patch.containsKey("aliasTitle")) ref.setAliasTitle(str(patch, "aliasTitle", ref.getAliasTitle()));
        if (patch.containsKey("released")) ref.setReleased(bool(patch.get("released"), Boolean.TRUE.equals(ref.getReleased())));
        if (patch.containsKey("weight")) ref.setWeight(intOrNull(patch.get("weight")) == null ? 0 : intOrNull(patch.get("weight")));
        contextProblemMapper.updateById(ref);
        practiceProgressCache.evictStanding(practiceId); // 题号/别名/放出变化，简单榜缓存失效
        return get(userId, canManageAll, practiceId);
    }

    /** 收藏列表精简视图（docs/23）：按 id 批量取练习卡片。 */
    public List<PracticeListItemView> listByIds(Long userId, boolean canManageAll, List<String> ids) {
        if (ids == null || ids.isEmpty()) return List.of();
        List<ContestEntity> entities = contestMapper.selectList(Wrappers.lambdaQuery(ContestEntity.class)
                .eq(ContestEntity::getOrigin, ORIGIN)
                .in(ContestEntity::getId, ids));
        List<PracticeListItemView> views = toListItems(entities, userId, canManageAll);
        // IN 查询不保证返回顺序，按传入 ids 重排（合集编排顺序 / 收藏时间倒序等）
        Map<String, PracticeListItemView> byId = views.stream()
                .collect(Collectors.toMap(PracticeListItemView::getId, Function.identity(), (a, b) -> a));
        return ids.stream().map(byId::get).filter(Objects::nonNull).toList();
    }

    // ── 我的进度 ──

    public PracticeProgressView progress(Long userId, boolean canManageAll, String id) {
        ContestEntity practice = mustPractice(id);
        boolean isManager = ContestAccess.isManager(userId, canManageAll, practice);
        if (!isManager && "private".equals(practice.getVisibility())) throw ApiException.notFound("练习不存在");
        if (userId == null) throw ApiException.unauthorized();
        List<PracticeProblemItemView> problems = listProblems(userId, canManageAll, id);
        int solved = (int) problems.stream().filter(p -> "accepted".equals(p.getMyStatus())).count();
        List<PracticeProgressView.ProblemState> states = problems.stream()
                .map(p -> PracticeProgressView.ProblemState.builder()
                        .label(p.getLabel()).problemId(p.getProblemId()).title(p.getTitle())
                        .myStatus(p.getMyStatus()).mySubmissionCount(p.getMySubmissionCount()).mySolvedAt(p.getMySolvedAt())
                        .build())
                .toList();
        int total = problems.size();
        return PracticeProgressView.builder()
                .practiceId(id)
                .total(total)
                .solved(solved)
                .percent(total == 0 ? 0 : Math.round(solved * 100f / total))
                .problems(states)
                .build();
    }

    // ── 简单榜 ──

    public PracticeStandingView standings(Long userId, boolean canManageAll, String id) {
        if (userId == null) throw ApiException.unauthorized();
        ContestEntity practice = mustPractice(id);
        boolean isManager = ContestAccess.isManager(userId, canManageAll, practice);
        if (!isManager && "private".equals(practice.getVisibility())) throw ApiException.notFound("练习不存在");
        boolean show = isManager || configBoolDefault(practice, "showLeaderboard", false);
        if (!show) {
            return PracticeStandingView.builder().practiceId(id).rows(List.of()).problemStats(List.of()).build();
        }
        // 缓存命中：补当前用户 me 视角（缓存 rows 不含 me）后直接返回
        PracticeStandingView cached = practiceProgressCache.getStanding(id);
        if (cached != null) {
            List<PracticeStandingView.Row> cachedRows = cached.getRows() == null ? List.of() : cached.getRows();
            for (PracticeStandingView.Row r : cachedRows) {
                r.setMe(userId != null && Objects.equals(r.getUserId(), String.valueOf(userId)));
            }
            cached.setMe(cachedRows.stream().filter(r -> r.isMe()).findFirst().orElse(null));
            return cached;
        }
        List<ContextProblemEntity> refs = refsOf(id);
        List<SubmissionEntity> subs = officialSubmissions(id);
        Map<Long, List<SubmissionEntity>> byUser = subs.stream()
                .filter(s -> s.getUserId() != null)
                .collect(Collectors.groupingBy(SubmissionEntity::getUserId));
        Map<Long, Set<Integer>> acceptedPerUser = new HashMap<>();
        Map<Long, OffsetDateTime> lastAcAt = new HashMap<>();
        Map<Long, Map<Integer, String>> cellPerUser = new HashMap<>();
        for (Map.Entry<Long, List<SubmissionEntity>> e : byUser.entrySet()) {
            Set<Integer> accepted = new HashSet<>();
            Set<Integer> attempted = new HashSet<>();
            OffsetDateTime last = null;
            for (SubmissionEntity s : e.getValue()) {
                if (s.getProblemId() != null) attempted.add(s.getProblemId());
                if (accepted(s)) {
                    accepted.add(s.getProblemId());
                    if (s.getSubmittedAt() != null && (last == null || s.getSubmittedAt().isAfter(last))) last = s.getSubmittedAt();
                }
            }
            acceptedPerUser.put(e.getKey(), accepted);
            lastAcAt.put(e.getKey(), last);
            Map<Integer, String> cells = new HashMap<>();
            for (Integer pid : attempted) cells.put(pid, accepted.contains(pid) ? "accepted" : "tried");
            cellPerUser.put(e.getKey(), cells);
        }
        List<Map.Entry<Long, Set<Integer>>> ranked = new ArrayList<>(acceptedPerUser.entrySet());
        ranked.sort((a, b) -> {
            int bySolved = Integer.compare(b.getValue().size(), a.getValue().size());
            if (bySolved != 0) return bySolved;
            OffsetDateTime ta = lastAcAt.get(a.getKey());
            OffsetDateTime tb = lastAcAt.get(b.getKey());
            if (ta == null || tb == null) return ta == tb ? 0 : (ta == null ? 1 : -1);
            return ta.compareTo(tb);
        });
        Map<Long, UserEntity> users = byUser.keySet().isEmpty() ? Map.of()
                : userMapper.selectBatchIds(byUser.keySet()).stream().collect(Collectors.toMap(UserEntity::getId, Function.identity()));
        List<String> labels = refs.stream().map(ContextProblemEntity::getLabel).toList();
        List<PracticeStandingView.Row> rows = new ArrayList<>();
        int rank = 0;
        for (Map.Entry<Long, Set<Integer>> e : ranked) {
            rank += 1;
            UserEntity u = users.get(e.getKey());
            Map<Integer, String> cells = cellPerUser.getOrDefault(e.getKey(), Map.of());
            rows.add(PracticeStandingView.Row.builder()
                    .userId(String.valueOf(e.getKey()))
                    .username(u == null ? null : u.getUsername())
                    .realName(displayName(u))
                    .avatarText(u == null ? null : u.getAvatarText())
                    .avatarUrl(u == null ? null : u.getAvatarUrl())
                    .className(u == null ? null : u.getClassName())
                    .rank(rank)
                    .solved(e.getValue().size())
                    .lastAcAt(lastAcAt.get(e.getKey()) == null ? null : lastAcAt.get(e.getKey()).toString())
                    .cells(refs.stream()
                            .map(ref -> cells.getOrDefault(ref.getProblemId(), "not_started"))
                            .toList())
                    .me(userId != null && Objects.equals(userId, e.getKey()))
                    .build());
        }
        Map<Integer, List<SubmissionEntity>> byProblem = subs.stream()
                .filter(s -> s.getProblemId() != null)
                .collect(Collectors.groupingBy(SubmissionEntity::getProblemId));
        List<PracticeStandingView.ProblemStat> stats = refs.stream().map(ref -> {
            List<SubmissionEntity> rows0 = byProblem.getOrDefault(ref.getProblemId(), List.of());
            Set<Long> attempted = rows0.stream().map(SubmissionEntity::getUserId).filter(Objects::nonNull).collect(Collectors.toSet());
            Set<Long> accepted = rows0.stream().filter(PracticeService::accepted).map(SubmissionEntity::getUserId).filter(Objects::nonNull).collect(Collectors.toSet());
            return PracticeStandingView.ProblemStat.builder()
                    .label(ref.getLabel()).solvedCount(accepted.size()).attemptCount(attempted.size()).build();
        }).toList();
        PracticeStandingView.Row me = rows.stream().filter(r -> r.isMe()).findFirst().orElse(null);
        PracticeStandingView view = PracticeStandingView.builder().practiceId(id).labels(labels).rows(rows).problemStats(stats).me(me).build();
        practiceProgressCache.putStanding(id, view); // put 时缓存类清 me
        return view;
    }

    // ── 提交记录 ──

    public Map<String, Object> listSubmissions(Long userId, boolean canManageAll, String id, int pageNo, int pageSize,
                                               String verdict, Integer problemId, String scope) {
        if (userId == null) throw ApiException.unauthorized();
        ContestEntity practice = mustPractice(id);
        boolean isManager = ContestAccess.isManager(userId, canManageAll, practice);
        if (!isManager && "private".equals(practice.getVisibility())) throw ApiException.notFound("练习不存在");
        String runKind = scope == null || scope.isBlank() ? "official" : scope;
        if (!Set.of("official", "admin_test").contains(runKind)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "不支持的练习提交范围");
        }
        if ("admin_test".equals(runKind) && !isManager) {
            throw ApiException.forbidden("仅练习管理员可查看验题提交");
        }
        boolean show = isManager || configBoolDefault(practice, "showSubmissions", true);
        if (!show) return Map.of("items", List.of(), "total", 0L, "pageNo", Math.max(1, pageNo), "pageSize", Math.max(1, Math.min(100, pageSize)));
        LambdaQueryWrapper<SubmissionEntity> query = Wrappers.lambdaQuery(SubmissionEntity.class)
                .eq(SubmissionEntity::getContextType, ORIGIN)
                .eq(SubmissionEntity::getContextId, id)
                .eq(SubmissionEntity::getContestRunKind, runKind);
        if ("official".equals(runKind)) query.eq(SubmissionEntity::getContestScoreEligible, true);
        if (verdict != null && !verdict.isBlank()) query.eq(SubmissionEntity::getVerdict, verdict);
        if (problemId != null) query.eq(SubmissionEntity::getProblemId, problemId);
        int safePageNo = Math.max(1, pageNo);
        int safePageSize = Math.max(1, Math.min(100, pageSize));
        long total = submissionMapper.selectCount(query);
        query.orderByDesc(SubmissionEntity::getSubmittedAt)
                .last("LIMIT " + safePageSize + " OFFSET " + ((long) (safePageNo - 1) * safePageSize));
        List<SubmissionEntity> entities = submissionMapper.selectList(query);
        Map<Integer, String> labels = refsOf(id).stream().filter(r -> r.getProblemId() != null)
                .collect(Collectors.toMap(ContextProblemEntity::getProblemId, ContextProblemEntity::getLabel, (a, b) -> a));
        Set<Long> submitterIds = entities.stream().map(SubmissionEntity::getUserId).filter(Objects::nonNull).collect(Collectors.toSet());
        Map<Long, UserEntity> users = submitterIds.isEmpty() ? Map.of()
                : userMapper.selectBatchIds(submitterIds).stream().collect(Collectors.toMap(UserEntity::getId, Function.identity()));
        // 批量取本页题目标题，替代逐行 problemTitle() 单查
        List<Integer> pageProblemIds = entities.stream()
                .map(SubmissionEntity::getProblemId).filter(java.util.Objects::nonNull).distinct().toList();
        Map<Integer, String> titleByProblemId = pageProblemIds.isEmpty() ? Map.of()
                : problemMapper.selectBatchIds(pageProblemIds).stream()
                        .filter(p -> p.getTitle() != null)
                        .collect(Collectors.toMap(ProblemEntity::getId, ProblemEntity::getTitle, (a, b) -> a));
        List<Map<String, Object>> items = entities.stream().map(s -> {
            UserEntity u = s.getUserId() == null ? null : users.get(s.getUserId());
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", s.getId());
            m.put("userId", s.getUserId() == null ? null : String.valueOf(s.getUserId()));
            m.put("userName", u == null ? null : displayName(u));
            m.put("userAvatar", u == null ? null : (u.getAvatarText() == null || u.getAvatarText().isBlank() ? "?" : u.getAvatarText()));
            m.put("avatarUrl", u == null ? null : u.getAvatarUrl());
            m.put("problemId", s.getProblemId() == null ? null : "P" + s.getProblemId());
            m.put("problemLabel", s.getProblemId() == null ? null : labels.get(s.getProblemId()));
            m.put("problemTitle", s.getProblemId() == null ? null : titleByProblemId.get(s.getProblemId()));
            m.put("language", s.getLanguage());
            m.put("verdict", s.getVerdict());
            m.put("score", s.getScore());
            m.put("timeMs", s.getTimeMs());
            m.put("memoryKb", s.getMemoryKb());
            m.put("submittedAt", s.getSubmittedAt() == null ? null : s.getSubmittedAt().toString());
            m.put("judgeStatus", s.getJudgeStatus());
            m.put("judgedAt", s.getJudgedAt() == null ? null : s.getJudgedAt().toString());
            return m;
        }).toList();
        return Map.of("items", items, "total", total, "pageNo", safePageNo, "pageSize", safePageSize);
    }

    // ── 工具 ──

    private ContestEntity mustPractice(String id) {
        ContestEntity practice = contestMapper.selectById(id);
        if (practice == null || !ORIGIN.equals(practice.getOrigin())) {
            throw ApiException.notFound("练习不存在");
        }
        return practice;
    }

    private List<ContextProblemEntity> refsOf(String id) {
        return contextProblemMapper.selectList(Wrappers.lambdaQuery(ContextProblemEntity.class)
                .eq(ContextProblemEntity::getContextType, ORIGIN)
                .eq(ContextProblemEntity::getContextId, id)
                .orderByAsc(ContextProblemEntity::getLabel));
    }

    private List<SubmissionEntity> officialSubmissions(String id) {
        // 榜单/进度聚合只用状态与时间字段，投影排除 code/testcase_results 大字段
        return submissionMapper.selectList(Wrappers.lambdaQuery(SubmissionEntity.class)
.select(SubmissionEntity::getId, SubmissionEntity::getUserId, SubmissionEntity::getProblemId,
                SubmissionEntity::getContestRunKind, SubmissionEntity::getRejudgeRunKind,
                SubmissionEntity::getVerdict, SubmissionEntity::getScore, SubmissionEntity::getSubmittedAt)
                .eq(SubmissionEntity::getContextType, ORIGIN)
                .eq(SubmissionEntity::getContextId, id)
                .eq(SubmissionEntity::getContestRunKind, "official")
                .eq(SubmissionEntity::getContestScoreEligible, true)
                .and(q -> q.eq(SubmissionEntity::getRejudgeRunKind, "submit").or().isNull(SubmissionEntity::getRejudgeRunKind)));
    }

    /** 某练习内指定管理员的验题提交（admin_test，不计入正式进度/榜单）。 */
    private List<SubmissionEntity> adminTestSubmissions(String id, Long userId) {
        return submissionMapper.selectList(Wrappers.lambdaQuery(SubmissionEntity.class)
                .eq(SubmissionEntity::getContextType, ORIGIN)
                .eq(SubmissionEntity::getContextId, id)
                .eq(SubmissionEntity::getUserId, userId)
                .eq(SubmissionEntity::getContestRunKind, "admin_test"));
    }

    /** [solved, total] 按练习 id 归集（列表批量；total 用预计算题目数，避免 N+1）。
     *  管理员（练习创建者）把自己的 admin_test 验题提交一并计入本人进度，使其能看到自己验题的进度；
     *  普通用户仅统计 official 提交。
     *  走 Redis 缓存（按 userId 全量，TTL 30 天 + 判题终态主动失效 solved）；命中缓存时 solved 取缓存、
     *  total 每次实时取 totalByContext，保证题单增删后 total 立即刷新。未覆盖的练习现算并合并写回。 */
    private Map<String, int[]> progressForUser(Long userId, List<String> contextIds, Map<String, Integer> totalByContext) {
        Map<String, int[]> out = new HashMap<>();
        if (userId == null || contextIds.isEmpty()) return out;
        Map<String, int[]> cached = practiceProgressCache.getProgress(userId);
        List<String> missing = contextIds.stream()
                .filter(id -> cached == null || !cached.containsKey(id))
                .toList();
        if (missing.isEmpty()) {
            // 缓存命中：solved 用缓存（判题终态主动失效保证即时），total 每次实时取，题单增删后立即正确
            for (String id : contextIds) {
                int[] v = cached.get(id);
                out.put(id, new int[]{v[0], totalByContext.getOrDefault(id, v[1])});
            }
            return out;
        }
        // 缓存未覆盖的练习现算：先填 {0, total}，保证未提交练习 total 也是真实题数
        for (String id : missing) {
            out.put(id, new int[]{0, totalByContext.getOrDefault(id, 0)});
        }
        List<SubmissionEntity> subs = submissionMapper.selectList(Wrappers.lambdaQuery(SubmissionEntity.class)
                .eq(SubmissionEntity::getContextType, ORIGIN)
                .in(SubmissionEntity::getContextId, missing)
                .eq(SubmissionEntity::getUserId, userId)
                .eq(SubmissionEntity::getContestRunKind, "official")
                .eq(SubmissionEntity::getContestScoreEligible, true));
        // 管理员自己创建的练习：验题提交（admin_test）也算入本人进度
        List<String> ownedIds = contestMapper.selectList(Wrappers.lambdaQuery(ContestEntity.class)
                        .select(ContestEntity::getId)
                        .in(ContestEntity::getId, missing)
                        .eq(ContestEntity::getCreatorId, userId))
                .stream().map(ContestEntity::getId).toList();
        if (!ownedIds.isEmpty()) {
            List<SubmissionEntity> ownTests = submissionMapper.selectList(Wrappers.lambdaQuery(SubmissionEntity.class)
                    .eq(SubmissionEntity::getContextType, ORIGIN)
                    .in(SubmissionEntity::getContextId, ownedIds)
                    .eq(SubmissionEntity::getUserId, userId)
                    .eq(SubmissionEntity::getContestRunKind, "admin_test"));
            List<SubmissionEntity> merged = new ArrayList<>(subs);
            merged.addAll(ownTests);
            subs = merged;
        }
        Map<String, Map<Integer, SubmissionEntity>> bestByContextProblem = new HashMap<>();
        for (SubmissionEntity s : subs) {
            if (s.getContextId() == null || s.getProblemId() == null) continue;
            bestByContextProblem.computeIfAbsent(s.getContextId(), k -> new HashMap<>())
                    .merge(s.getProblemId(), s, (a, b) -> accepted(a) ? a : b);
        }
        for (Map.Entry<String, Map<Integer, SubmissionEntity>> e : bestByContextProblem.entrySet()) {
            int solved = 0;
            for (SubmissionEntity s : e.getValue().values()) {
                if (accepted(s)) solved++;
            }
            int total = totalByContext.getOrDefault(e.getKey(), 0);
            out.put(e.getKey(), new int[]{solved, total});
        }
        // 合并缓存中已覆盖的（contextIds 命中部分）；total 同样实时覆盖
        if (cached != null) {
            for (String id : contextIds) {
                if (cached.containsKey(id)) {
                    int[] v = cached.get(id);
                    out.putIfAbsent(id, new int[]{v[0], totalByContext.getOrDefault(id, v[1])});
                }
            }
        }
        // 全量合并写回（保留该用户其他练习的进度）
        Map<String, int[]> mergedCache = cached == null ? new HashMap<>() : new HashMap<>(cached);
        mergedCache.putAll(out);
        practiceProgressCache.putProgress(userId, mergedCache);
        return out;
    }

    private List<String> practicedContextIds(Long userId) {
        return submissionMapper.selectList(Wrappers.lambdaQuery(SubmissionEntity.class)
                        .select(SubmissionEntity::getContextId)
                        .eq(SubmissionEntity::getContextType, ORIGIN)
                        .eq(SubmissionEntity::getUserId, userId)
                        .in(SubmissionEntity::getContestRunKind, List.of("official", "admin_test")))
                .stream().map(SubmissionEntity::getContextId).filter(Objects::nonNull).distinct().toList();
    }

    private String problemTitle(Integer problemId) {
        ProblemEntity p = problemMapper.selectById(problemId);
        return p == null ? null : p.getTitle();
    }

    private String nextLabel(String id) {
        long count = contextProblemMapper.selectCount(Wrappers.lambdaQuery(ContextProblemEntity.class)
                .eq(ContextProblemEntity::getContextType, ORIGIN)
                .eq(ContextProblemEntity::getContextId, id));
        int index = (int) count;
        return index < 26 ? String.valueOf((char) ('A' + index)) : "Z" + (index - 25);
    }

    private void ensureLabelAvailable(String id, String label, Integer excludeProblemId) {
        List<ContextProblemEntity> existing = refsOf(id);
        boolean dup = existing.stream().anyMatch(r -> r.getLabel().equalsIgnoreCase(label)
                && (excludeProblemId == null || !Objects.equals(r.getProblemId(), excludeProblemId)));
        if (dup) throw new ApiException(ErrorCode.VALIDATION_FAILED, "题号 " + label + " 已被占用");
    }

    private static boolean accepted(SubmissionEntity s) {
        return "AC".equals(s.getVerdict()) || (s.getScore() != null && s.getScore() >= 100);
    }

    private static boolean hasPassword(ContestEntity e) {
        return e.getPassword() != null && !e.getPassword().isBlank();
    }

    private static PracticeListItemView.DifficultyHint toDifficultyHint(ContestEntity e) {
        if (e.getDifficultyLevel() == null) return null;
        return PracticeListItemView.DifficultyHint.builder()
                .level(e.getDifficultyLevel()).text(e.getDifficultyText()).build();
    }

    /** 实时统计某练习的正式参与人数（对齐比赛 ContestService.countOfficialParticipants）。 */
    private int countOfficialParticipants(String practiceId) {
        Long count = contestRegistrationMapper.selectCount(Wrappers.lambdaQuery(ContestRegistrationEntity.class)
                .eq(ContestRegistrationEntity::getContestId, practiceId)
                .eq(ContestRegistrationEntity::getVirtual, false));
        return count == null ? 0 : count.intValue();
    }

    private ContestRegistrationEntity findRegistration(String practiceId, Long userId, boolean virtual) {
        return contestRegistrationMapper.selectOne(Wrappers.lambdaQuery(ContestRegistrationEntity.class)
                .eq(ContestRegistrationEntity::getContestId, practiceId)
                .eq(ContestRegistrationEntity::getUserId, userId)
                .eq(ContestRegistrationEntity::getVirtual, virtual));
    }

    /**
     * 参加练习（对齐比赛 ContestService.enter）：首次进入自动创建 official 报名记录，
     * 并实时刷新 participants。管理员无需参加（验题提交即官方提交）。
     */
    @Transactional
    public PracticeView enter(Long userId, boolean canManageAll, String id, String password) {
        if (userId == null) throw ApiException.unauthorized();
        ContestEntity practice = mustPractice(id);
        if (ContestAccess.isManager(userId, canManageAll, practice)) {
            throw ApiException.forbidden("管理员无需参加练习，练习题提交将作为验题提交");
        }
        boolean canView = ContestAccess.isManager(userId, canManageAll, practice) || !"private".equals(practice.getVisibility());
        if (!canView) throw ApiException.notFound("练习不存在");
        ensurePasswordIfNeeded(practice, password);
        String phase = deriveStatus(practice);
        if ("archived".equals(phase)) {
            throw ApiException.forbidden("练习已归档，不可参加");
        }
        // 对齐比赛 ContestService.enter：已关闭不可加入（waiting 可先加入占位，开放后做题）
        if ("ended".equals(phase)) {
            throw new ApiException(ErrorCode.CONFLICT, "练习已关闭，不可参加");
        }
        if (findRegistration(id, userId, false) == null) {
            ContestRegistrationEntity reg = new ContestRegistrationEntity();
            reg.setContestId(id);
            reg.setUserId(userId);
            reg.setVirtual(false);
            reg.setRegisteredAt(OffsetDateTime.now());
            try {
                contestRegistrationMapper.insert(reg);
                practice.setParticipants(countOfficialParticipants(id));
                contestMapper.updateById(practice);
            } catch (org.springframework.dao.DuplicateKeyException ignored) {
                // 并发参加：唯一索引兜底，忽略本次
            }
        }
        return get(userId, canManageAll, id);
    }

    private void ensurePasswordIfNeeded(ContestEntity practice, String password) {
        if (!"password".equals(practice.getVisibility())) return;
        String stored = practice.getPassword();
        if (stored == null || stored.isBlank()) {
            throw ApiException.forbidden("口令练习口令尚未配置");
        }
        if (password == null || password.isBlank() || !contestService.verifyPassword(stored, password)) {
            throw ApiException.forbidden("练习口令错误");
        }
    }

    private static boolean configBool(ContestEntity e, String key) {
        Map<String, Object> cfg = e.getCompetitiveConfig();
        if (cfg == null) return false;
        Object raw = cfg.get(key);
        if (raw instanceof Boolean b) return b;
        return raw != null && Boolean.parseBoolean(String.valueOf(raw));
    }

    private static boolean configBoolDefault(ContestEntity e, String key, boolean def) {
        Map<String, Object> cfg = e.getCompetitiveConfig();
        if (cfg == null || !cfg.containsKey(key)) return def;
        Object raw = cfg.get(key);
        if (raw instanceof Boolean b) return b;
        return raw != null && Boolean.parseBoolean(String.valueOf(raw));
    }

    /** 读 competitiveConfig.interaction.<key>（对齐比赛 CompetitiveConfig.interaction 结构）。 */
    private static boolean interactionBool(ContestEntity e, String key, boolean def) {
        Map<String, Object> cfg = e.getCompetitiveConfig();
        if (cfg == null) return def;
        Object interaction = cfg.get("interaction");
        if (!(interaction instanceof Map<?, ?> m)) return def;
        if (!m.containsKey(key)) return def;
        Object raw = m.get(key);
        if (raw instanceof Boolean b) return b;
        return raw != null && Boolean.parseBoolean(String.valueOf(raw));
    }

    private Integer normalizeProblemId(Object raw) {
        if (raw == null) return null;
        String value = String.valueOf(raw).trim().toUpperCase(Locale.ROOT);
        if (value.startsWith("P")) value = value.substring(1);
        if (value.isBlank()) return null;
        try {
            return Integer.parseInt(value);
        } catch (NumberFormatException ex) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "题目 ID 格式不正确");
        }
    }

    private Integer allocateProblemId() {
        Integer next = jdbcTemplate.queryForObject(
                "SELECT GREATEST(nextval('problems_id_seq'), 1001)", Integer.class);
        return next == null ? 1001 : next;
    }

    private String newPracticeId() {
        return "pc-" + UUID.randomUUID().toString().replace("-", "").substring(0, 10);
    }

    private String newRefId() {
        return "cp-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
    }

    private static int safePage(Integer pageNo) {
        return pageNo == null || pageNo < 1 ? 1 : pageNo;
    }

    private static int safeSize(Integer pageSize) {
        return pageSize == null || pageSize < 1 ? 20 : Math.min(pageSize, 200);
    }

    private static String str(Map<String, Object> map, String key, String def) {
        Object raw = map.get(key);
        if (raw == null) return def;
        String value = String.valueOf(raw);
        return "null".equalsIgnoreCase(value) ? null : value;
    }

    private static boolean bool(Object raw, boolean def) {
        if (raw == null) return def;
        if (raw instanceof Boolean b) return b;
        return Boolean.parseBoolean(String.valueOf(raw));
    }

    private static Integer intOrNull(Object raw) {
        if (raw == null) return null;
        try {
            return Integer.parseInt(String.valueOf(raw));
        } catch (NumberFormatException ex) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "数值字段格式不正确");
        }
    }

    private static OffsetDateTime parseTime(Object raw, OffsetDateTime def) {
        if (raw == null) return def;
        String value = String.valueOf(raw).trim();
        if (value.isEmpty()) return null;
        try {
            return OffsetDateTime.parse(value);
        } catch (Exception ex) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "时间格式不合法");
        }
    }

    private static String toIso(OffsetDateTime value) {
        return value == null ? null : value.toString();
    }
}
