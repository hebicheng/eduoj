package com.eduoj.contest.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.contest.dto.ContestListItemView;
import com.eduoj.contest.dto.ContestView;
import com.eduoj.contest.dto.StandingView;
import com.eduoj.contest.entity.ContestEntity;
import com.eduoj.contest.entity.ContestRegistrationEntity;
import com.eduoj.contest.entity.ContextProblemEntity;
import com.eduoj.contest.entity.RatingRecordEntity;
import com.eduoj.contest.mapper.ContestMapper;
import com.eduoj.contest.mapper.RatingRecordMapper;
import com.eduoj.contest.mapper.ContestRegistrationMapper;
import com.eduoj.contest.mapper.ContextProblemMapper;
import com.eduoj.problem.entity.ProblemEntity;
import com.eduoj.problem.mapper.ProblemMapper;
import com.eduoj.user.entity.UserEntity;
import com.eduoj.user.mapper.UserMapper;
import com.eduoj.problem.service.ContestProblemScoreSyncService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.time.YearMonth;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.function.Function;

@Service
@RequiredArgsConstructor
@Slf4j
public class ContestService {

    private static final Set<String> FORMATS = Set.of("ACM", "OI");
    private static final Set<String> VISIBILITIES = Set.of("public", "password", "private");

    private final ContestMapper contestMapper;
    private final ContextProblemMapper contextProblemMapper;
    private final ContestRegistrationMapper contestRegistrationMapper;
    private final ProblemMapper problemMapper;
    private final ContestProblemScoreSyncService contestProblemScoreSyncService;
    private final PasswordEncoder passwordEncoder;
    private final ContestStandingService contestStandingService;
    private final UserMapper userMapper;
    private final JdbcTemplate jdbcTemplate;
    private final RatingRecordMapper ratingRecordMapper;
    private final ContestAuditService contestAuditService;
    private final ContestPermissionService contestPermissionService;
    private final com.eduoj.infra.notification.service.NotificationService notificationService;
    private final com.eduoj.infra.notification.mapper.AnnouncementMapper announcementMapper;
    private final com.eduoj.favorite.service.FavoriteService favoriteService;

    /**
     * 比赛列表（分页 + 搜索，业界标准：服务端分页返回 total，docs/19 补全）。
     * 支持 keyword 标题搜索、status（all/running/waiting/ended）、participated（我参赛的）、
     * format（赛制 ACM/OI 过滤）、owner/scope（manage/mine 创建者视角）、pageNo/pageSize。
     * 课程作业/考试活动（origin='course'）一律不出现在比赛列表。
     */
    public ContestPageResult list(Long userId, boolean canManageAll, String owner, String scope,
                                  String status, Boolean participated, String keyword,
                                  String format, Integer pageNo, Integer pageSize) {
        LambdaQueryWrapper<ContestEntity> query = Wrappers.lambdaQuery(ContestEntity.class)
                .isNull(ContestEntity::getOrigin); // 课程作业/考试活动不出现在比赛列表（排序在 count 后追加）
        // countBase：与主查询相同 scope 过滤，供 counts 统计（保证 tab 计数与列表条目口径一致），不含 status/keyword/format
        LambdaQueryWrapper<ContestEntity> countBase = Wrappers.lambdaQuery(ContestEntity.class)
                .isNull(ContestEntity::getOrigin);
        boolean manageScope = scope != null && "manage".equalsIgnoreCase(scope.trim());
        boolean mineOwner = "mine".equals(owner);
        if (manageScope) {
            if (userId == null) throw ApiException.unauthorized();
            if (!canManageAll) {
                query.eq(ContestEntity::getCreatorId, userId);
                countBase.eq(ContestEntity::getCreatorId, userId);
            }
        } else if (mineOwner) {
            if (userId == null) throw ApiException.unauthorized();
            query.eq(ContestEntity::getCreatorId, userId);
            countBase.eq(ContestEntity::getCreatorId, userId);
        } else if (!canManageAll) {
            if (userId == null) {
                query.ne(ContestEntity::getVisibility, "private");
                countBase.ne(ContestEntity::getVisibility, "private");
            } else {
                query.and(w -> w.ne(ContestEntity::getVisibility, "private")
                        .or()
                        .eq(ContestEntity::getCreatorId, userId));
                countBase.and(w -> w.ne(ContestEntity::getVisibility, "private")
                        .or()
                        .eq(ContestEntity::getCreatorId, userId));
            }
        }
        // participated=true：我参赛/进入过的比赛（official/virtual registration）
        if (Boolean.TRUE.equals(participated)) {
            if (userId == null) throw ApiException.unauthorized();
            List<String> mineIds = contestRegistrationMapper.selectList(Wrappers.lambdaQuery(ContestRegistrationEntity.class)
                            .eq(ContestRegistrationEntity::getUserId, userId))
                    .stream().map(ContestRegistrationEntity::getContestId).distinct().toList();
            if (mineIds.isEmpty()) {
                return new ContestPageResult(List.of(), 0L, pageNo == null ? 1 : pageNo, pageSize == null ? 20 : pageSize,
                        withMyCount(scopeStatusCounts(countBase), userId));
            }
            query.in(ContestEntity::getId, mineIds);
            countBase.in(ContestEntity::getId, mineIds);
        }
        // status 按时间窗现算（与 derivePhase 同一口径）；archived 需显式 status=archived 才展示（管理端 tab）
        OffsetDateTime now = OffsetDateTime.now();
        String st = status == null ? "all" : status.trim().toLowerCase(Locale.ROOT);
        if ("archived".equals(st)) {
            query.eq(ContestEntity::getLifecycleStatus, "archived");
        } else {
            if ("running".equals(st)) {
                query.and(w -> w.le(ContestEntity::getStartAt, now)
                        .and(x -> x.gt(ContestEntity::getEndAt, now)));
            } else if ("waiting".equals(st)) {
                query.gt(ContestEntity::getStartAt, now);
            } else if ("ended".equals(st)) {
                query.le(ContestEntity::getEndAt, now);
            }
            query.ne(ContestEntity::getLifecycleStatus, "archived");
        }
        if (keyword != null && !keyword.isBlank()) {
            query.like(ContestEntity::getTitle, keyword.trim());
        }
        // format：赛制过滤（ACM/OI，忽略大小写，统一转大写匹配）
        if (format != null && !format.isBlank()) {
            query.eq(ContestEntity::getFormat, format.trim().toUpperCase(Locale.ROOT));
        }
        // total：过滤后总数（不含分页；PG 的 COUNT 不允许带 ORDER BY，排序在 count 之后追加）
        Long total = contestMapper.selectCount(query);
        query.orderByDesc(ContestEntity::getPinned).orderByDesc(ContestEntity::getStartAt).orderByDesc(ContestEntity::getCreatedAt);
        int page = pageNo == null || pageNo < 1 ? 1 : pageNo;
        int size = pageSize == null || pageSize < 1 ? 20 : Math.min(pageSize, 200);
        query.last("LIMIT " + size + " OFFSET " + Math.max(0, (page - 1) * size));
        List<ContestEntity> entities = contestMapper.selectList(query);
        entities = filterVisibleContests(entities, userId, canManageAll);
        List<ContestListItemView> views = toListItems(entities, userId, canManageAll);
        return new ContestPageResult(views, total == null ? 0L : total, page, size, withMyCount(scopeStatusCounts(countBase), userId));
    }

    /** 在状态计数基础上补充"我参赛/进入过"的比赛数（my tab 统计） */
    private Map<String, Long> withMyCount(Map<String, Long> counts, Long userId) {
        if (userId == null) return counts;
        // 与 participated 列表完全同口径：按 contestId 去重（正式+虚拟对同一比赛最多 2 条记录），
        // 且排除课程活动（origin 非空）与归档比赛——否则"已参赛 N 场"会用记录数导致虚高（如 11 场 vs 10 条）。
        List<String> mineIds = contestRegistrationMapper.selectList(
                        Wrappers.lambdaQuery(ContestRegistrationEntity.class)
                                .eq(ContestRegistrationEntity::getUserId, userId))
                .stream().map(ContestRegistrationEntity::getContestId).distinct().toList();
        long my = 0;
        if (!mineIds.isEmpty()) {
            Long cnt = contestMapper.selectCount(Wrappers.lambdaQuery(ContestEntity.class)
                    .isNull(ContestEntity::getOrigin)
                    .ne(ContestEntity::getLifecycleStatus, "archived")
                    .in(ContestEntity::getId, mineIds));
            my = cnt == null ? 0 : cnt;
        }
        counts.put("my", my);
        return counts;
    }

    /**
     * scope 条件下各状态比赛计数（管理端 tab，不含 status/keyword/format 过滤；含课程活动排除）。
     * 状态按时间窗现算（与 derivePhase / 列表 status 同一口径），不按存储的 lifecycleStatus 分组，
     * 保证 tab 计数与列表条目一致；scope 过滤与主查询完全一致（countBase）。
     */
    private Map<String, Long> scopeStatusCounts(LambdaQueryWrapper<ContestEntity> countBase) {
        Map<String, Long> counts = new HashMap<>();
        List<ContestEntity> rows = contestMapper.selectList(countBase.select(
                ContestEntity::getId, ContestEntity::getStartAt, ContestEntity::getEndAt, ContestEntity::getLifecycleStatus));
        OffsetDateTime now = OffsetDateTime.now();
        for (ContestEntity row : rows) {
            String st;
            if ("archived".equals(row.getLifecycleStatus())) {
                st = "archived";
            } else if (row.getStartAt() != null && now.isBefore(row.getStartAt())) {
                st = "waiting";
            } else if (row.getEndAt() != null && !now.isBefore(row.getEndAt())) {
                st = "ended";
            } else {
                st = "running";
            }
            counts.merge(st, 1L, Long::sum);
        }
        counts.putIfAbsent("waiting", 0L);
        counts.putIfAbsent("running", 0L);
        counts.putIfAbsent("ended", 0L);
        counts.putIfAbsent("archived", 0L);
        // "全部" = 非归档总数（归档独立在 archived tab，与 list 的 status=all 排除 archived 一致），
        // 由各状态之和减归档得到，新增状态也自动计入，避免前端硬编码求和口径。
        long archivedCnt = counts.getOrDefault("archived", 0L);
        long allCnt = counts.values().stream().mapToLong(Long::longValue).sum() - archivedCnt;
        counts.put("all", allCnt);
        return counts;
    }

    /** 比赛分页结果（items/total/pageNo/pageSize，与题目/用户列表接口一致；counts=各状态计数供管理端） */
    public record ContestPageResult(List<ContestListItemView> items, long total, int pageNo, int pageSize,
                                    Map<String, Long> counts) {
    }

    /**
     * 比赛日历: 返回指定月份(格式 yyyy-MM)内每日的比赛列表。
     * month 为空时取当前月。
     */
    public List<Map<String, Object>> calendar(String month) {
        YearMonth ym;
        if (month == null || month.isBlank()) {
            ym = YearMonth.now();
        } else {
            try {
                ym = YearMonth.parse(month);
            } catch (java.time.format.DateTimeParseException ex) {
                // P2-8（docs/19）：非法月份参数返回 400 而非 500
                throw new ApiException(ErrorCode.VALIDATION_FAILED, "月份格式不正确（应为 yyyy-MM）");
            }
        }
        OffsetDateTime from = ym.atDay(1).atStartOfDay().atOffset(java.time.ZoneOffset.UTC);
        OffsetDateTime to = ym.plusMonths(1).atDay(1).atStartOfDay().atOffset(java.time.ZoneOffset.UTC);
        LambdaQueryWrapper<ContestEntity> query = Wrappers.lambdaQuery(ContestEntity.class)
                .isNull(ContestEntity::getOrigin) // 课程活动不出现在比赛日历
                .ge(ContestEntity::getStartAt, from)
                .lt(ContestEntity::getStartAt, to)
                .orderByAsc(ContestEntity::getStartAt);
        List<ContestEntity> contests = contestMapper.selectList(query);
        // 按日分组
        Map<Integer, List<Map<String, Object>>> byDay = new TreeMap<>();
        for (ContestEntity c : contests) {
            int day = c.getStartAt().getDayOfMonth();
            byDay.computeIfAbsent(day, k -> new ArrayList<>()).add(Map.of(
                    "id", c.getId(),
                    "title", c.getTitle() == null ? "" : c.getTitle(),
                    "startAt", c.getStartAt().toString(),
                    "format", c.getFormat() == null ? "" : c.getFormat(),
                    "status", c.getLifecycleStatus() == null ? "" : c.getLifecycleStatus()
            ));
        }
        return byDay.entrySet().stream()
                .sorted(Map.Entry.comparingByKey())
                .map(e -> {
                    Map<String, Object> day = new LinkedHashMap<>();
                    day.put("day", e.getKey());
                    day.put("contests", e.getValue());
                    return day;
                })
                .toList();
    }

    /** 管理员工作台统计卡。 */
    public Map<String, Object> stats() {
        Long running = contestMapper.selectCount(Wrappers.lambdaQuery(ContestEntity.class)
                .isNull(ContestEntity::getOrigin) // 课程作业/考试活动不计入比赛统计
                .eq(ContestEntity::getLifecycleStatus, "running"));
        Long waiting = contestMapper.selectCount(Wrappers.lambdaQuery(ContestEntity.class)
                .isNull(ContestEntity::getOrigin)
                .eq(ContestEntity::getLifecycleStatus, "waiting"));
        Long ended = contestMapper.selectCount(Wrappers.lambdaQuery(ContestEntity.class)
                .isNull(ContestEntity::getOrigin)
                .eq(ContestEntity::getLifecycleStatus, "ended"));
        Long archived = contestMapper.selectCount(Wrappers.lambdaQuery(ContestEntity.class)
                .isNull(ContestEntity::getOrigin)
                .eq(ContestEntity::getLifecycleStatus, "archived"));
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("running", running);
        result.put("waiting", waiting);
        result.put("ended", ended);
        result.put("archived", archived);
        result.put("total", running + waiting + ended + archived);
        return result;
    }

    /**
     * 未来 N 天比赛列表(管理员工作台"未来 7 天")。
     * 仅对 manage-all 开放(Controller 层 capability 校验)；按调用者视角输出，
     * 不再写死管理员视角；课程作业/考试活动与私有赛按权限过滤。
     */
    public List<ContestView> upcoming(Long userId, boolean canManageAll, int days) {
        OffsetDateTime now = OffsetDateTime.now();
        OffsetDateTime to = now.plusDays(days);
        LambdaQueryWrapper<ContestEntity> query = Wrappers.lambdaQuery(ContestEntity.class)
                .isNull(ContestEntity::getOrigin) // 课程作业/考试活动不出现在比赛工作台
                .in(ContestEntity::getLifecycleStatus, List.of("waiting", "running"))
                .ge(ContestEntity::getStartAt, now)
                .le(ContestEntity::getStartAt, to)
                .orderByAsc(ContestEntity::getStartAt);
        if (!canManageAll) {
            if (userId == null) throw ApiException.unauthorized();
            query.and(w -> w.ne(ContestEntity::getVisibility, "private")
                    .or()
                    .eq(ContestEntity::getCreatorId, userId));
        }
        List<ContestEntity> entities = contestMapper.selectList(query);
        return toViews(entities, userId, canManageAll, canManageAll);
    }

    public ContestView get(Long userId, boolean canManageAll, String id) {
        ContestEntity contest = mustContest(id);
        contestPermissionService.requireOverviewRead(contestPermissionService.decide(userId, canManageAll, contest));
        return toOverviewView(contest, userId, canManageAll);
    }

    public ContestView getManage(Long userId, boolean canManageAll, String id) {
        ContestEntity contest = mustContest(id);
        ensureManage(userId, canManageAll, contest);
        return toView(contest, userId, canManageAll, true);
    }

    public List<ContestView.ContestProblemRefView> listProblems(Long userId, boolean canManageAll, String id) {
        ContestEntity contest = mustContest(id);
        ContestAccessDecision decision = contestPermissionService.decide(userId, canManageAll, contest);
        contestPermissionService.requireContentRead(decision);
        // 用完整视图组装题单（toView 含 released 过滤：管理端全量、学生端按 released/分时放题规则可见）。
        // 修复：原实现走 get() → toOverviewView（总览视图只含题目数量、不含列表），导致课程作业/考试题单恒为空。
        ContestView view = toView(contest, userId, canManageAll, decision.manager());
        return view.getProblems() == null ? List.of() : view.getProblems();
    }

    @Transactional
    public ContestView create(Long userId, boolean canManageAll, Map<String, Object> payload) {
        if (userId == null) throw ApiException.unauthorized();
        ContestEntity entity = new ContestEntity();
        entity.setId(newContestId());
        entity.setCreatorId(userId);
        entity.setLifecycleStatus("waiting"); // v2: 创建即 waiting,无 draft
        entity.setParticipants(0);
        entity.setFrozen(false);
        entity.setExamMode(false);
        applyEditableFields(entity, payload, true);
        validateContestWindow(entity.getStartAt(), entity.getEndAt());
        contestMapper.insert(entity);
        // 创建即封榜：与独立封榜接口走同一 markFrozen（持久化 freeze_at + 预热），
        // freezeAt=now；空榜缓存正确（冻结榜只含 freezeAt 前提交）。
        if (ContestAccess.freezeActive(entity)) {
            contestStandingService.markFrozen(entity.getId(), true, OffsetDateTime.now());
        }
        return toView(entity, userId, canManageAll, true);
    }

    @Transactional
    public ContestView update(Long userId, boolean canManageAll, String contestId, Map<String, Object> patch) {
        ContestEntity contest = mustContest(contestId);
        ensureManage(userId, canManageAll, contest);
        // 基本配置各阶段可改；仅赛制创建后锁定（见 applyEditableFields）
        applyEditableFields(contest, patch, false);
        validateContestWindow(contest.getStartAt(), contest.getEndAt());
        validateVisibility(contest);
        contestMapper.updateById(contest);
        return toView(contest, userId, canManageAll, true);
    }

    @Transactional
    public ContestView publish(Long userId, boolean canManageAll, String contestId) {
        ContestEntity contest = mustContest(contestId);
        ensureManage(userId, canManageAll, contest);
        if ("archived".equals(contest.getLifecycleStatus()) || "ended".equals(contest.getLifecycleStatus())) {
            throw new ApiException(ErrorCode.CONFLICT, "当前比赛状态不允许发布");
        }
        List<ContextProblemEntity> refs = listContestRefs(List.of(contestId)).getOrDefault(contestId, List.of());
        if (refs.isEmpty()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "至少需要配置 1 道赛题");
        }
        Map<Integer, ProblemEntity> problemMap = loadProblemMap(refs.stream().map(ContextProblemEntity::getProblemId).toList());
        List<String> missing = new ArrayList<>();
        for (ContextProblemEntity ref : refs) {
            ProblemEntity p = problemMap.get(ref.getProblemId());
            if (p == null) {
                missing.add(ref.getLabel() + ": 题目不存在");
                continue;
            }
            if (blank(p.getTitle())) missing.add(ref.getLabel() + ": 缺少标题");
            if (blank(p.getStatement())) missing.add(ref.getLabel() + ": 缺少题面");
            if (blank(p.getTestcaseId())) missing.add(ref.getLabel() + ": 未绑定测试数据");
        }
        if (!missing.isEmpty()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "发布校验未通过", Map.of("missing", missing));
        }
        validateContestWindow(contest.getStartAt(), contest.getEndAt());
        validateVisibility(contest);
        // v2: 发布即 waiting(未开始);到 startAt 时调度器切 running
        contest.setLifecycleStatus("waiting");
        contestMapper.updateById(contest);
        // 发布时默认放出全部赛题；后续若做“分时放题”可改为按配置选择性 release
        for (ContextProblemEntity ref : refs) {
            if (!Boolean.TRUE.equals(ref.getReleased())) {
                ref.setReleased(true);
                contextProblemMapper.updateById(ref);
            }
        }
        contestAuditService.record(userId, contestId, "publish", Map.of(
                "startAt", contest.getStartAt() == null ? null : contest.getStartAt().toString(),
                "endAt", contest.getEndAt() == null ? null : contest.getEndAt().toString(),
                "problemCount", refs.size()
        ));
        return toView(contest, userId, canManageAll, true);
    }

    @Transactional
    public ContestView archive(Long userId, boolean canManageAll, String contestId) {
        ContestEntity contest = mustContest(contestId);
        ensureManage(userId, canManageAll, contest);
        contest.setLifecycleStatus("archived");
        contestMapper.updateById(contest);
        contestAuditService.record(userId, contestId, "archive", Map.of());
        return toView(contest, userId, canManageAll, true);
    }

    /** 置顶/取消置顶到列表 Hero（任意状态可置顶；管理端操作） */
    @Transactional
    public ContestView pin(Long userId, boolean canManageAll, String contestId, boolean pinned) {
        ContestEntity contest = mustContest(contestId);
        ensureManage(userId, canManageAll, contest);
        contest.setPinned(pinned);
        contestMapper.updateById(contest);
        contestAuditService.record(userId, contestId, pinned ? "pin" : "unpin", Map.of());
        return toView(contest, userId, canManageAll, true);
    }

    @Transactional
    public void delete(Long userId, boolean canManageAll, String contestId) {
        ContestEntity contest = mustContest(contestId);
        ensureManage(userId, canManageAll, contest);
        String phase = derivePhase(contest);
        // v2: 仅 waiting/ended 可删除;running 不可误删
        if ("running".equals(phase) || "archived".equals(phase)) {
            throw new ApiException(ErrorCode.CONFLICT, "进行中和已归档比赛不可删除");
        }
        contestAuditService.record(userId, contestId, "delete", Map.of("phase", phase));
        // 清理赛题关联与 clone 出的 context 题
        List<ContextProblemEntity> refs = listContestRefs(List.of(contestId)).getOrDefault(contestId, List.of());
        for (ContextProblemEntity ref : refs) {
            Integer problemId = ref.getProblemId();
            contextProblemMapper.deleteById(ref.getId());
            if (problemId != null) {
                ProblemEntity problem = problemMapper.selectById(problemId);
                if (problem != null
                        && "context".equals(problem.getKind())
                        && "contest".equals(problem.getSourceContextType())
                        && contestId.equals(problem.getSourceContextId())) {
                    problemMapper.deleteById(problemId);
                }
            }
        }
        contestRegistrationMapper.delete(Wrappers.lambdaQuery(ContestRegistrationEntity.class)
                .eq(ContestRegistrationEntity::getContestId, contestId));
        // P1-10: submissions.context_id 无 FK 引用（孤儿提交残留）→ 手动清理
        jdbcTemplate.update("DELETE FROM submissions WHERE context_type = 'contest' AND context_id = ?", contestId);
        // 删除链路完整清理：Rating 结算记录 / 比赛公告（infra 统一表）/ Redis 榜单缓存（含冻结快照）
        // —— 防止已终榜/已归档数据的残留引用（个人 Rating 走势、公告列表、排行榜缓存）
        ratingRecordMapper.delete(Wrappers.lambdaQuery(RatingRecordEntity.class)
                .eq(RatingRecordEntity::getContestId, contestId));
        announcementMapper.delete(Wrappers.lambdaQuery(com.eduoj.infra.notification.entity.AnnouncementEntity.class)
                .eq(com.eduoj.infra.notification.entity.AnnouncementEntity::getScope, "contest")
                .eq(com.eduoj.infra.notification.entity.AnnouncementEntity::getTargetId, contestId));
        contestStandingService.evictContestCache(contestId);
        contestMapper.deleteById(contestId);
    }

    @Transactional
    public ContestView freeze(Long userId, boolean canManageAll, String contestId, boolean frozen) {
        return freeze(userId, canManageAll, contestId, frozen, null, null);
    }

    @Transactional
    public ContestView freeze(Long userId, boolean canManageAll, String contestId, boolean frozen, Boolean hideOwnResult) {
        return freeze(userId, canManageAll, contestId, frozen, hideOwnResult, null);
    }

    @Transactional
    public ContestView freeze(Long userId, boolean canManageAll, String contestId, boolean frozen,
                              Boolean hideOwnResult, String requestedFreezeAt) {
        ContestEntity contest = mustContest(contestId);
        ensureManage(userId, canManageAll, contest);
        OffsetDateTime freezeAt = frozen ? parseFreezeAt(requestedFreezeAt) : null;
        if (frozen && ContestAccess.freezeActive(contest)) {
            throw ApiException.conflict("比赛当前已封榜；请先解封后再设置新的截断时间");
        }
        if (frozen && hideOwnResult != null) {
            ContestAccess.putFreezeConfig(contest, Map.of("hideOwnResult", hideOwnResult));
        }
        // 统一写 competitive.freeze.active，并镜像 contest.frozen
        ContestAccess.setFreezeActive(contest, frozen);
        contestMapper.updateById(contest);
        contestStandingService.markFrozen(contestId, frozen, freezeAt);
        contestAuditService.record(userId, contestId, frozen ? "freeze" : "unfreeze", Map.of(
                "frozen", frozen,
                "freezeAt", freezeAt == null ? "" : freezeAt.toString(),
                "source", "competitive.freeze.active"
        ));
        return toView(contest, userId, canManageAll, true);
    }

    /**
     * 解析封榜截断时间。注意：不限制 freezeAt 与 startAt 的先后——
     * 封榜行为只依赖「提交时间 vs freeze_at」的比较：freezeAt 早于比赛开始（如课程考试
     * 「创建即封榜」freezeAt=创建时刻 < 未来 startAt）时，所有比赛提交都命中封榜后分支，
     * 即整场闭卷，正是所需语义，不构成非法输入。
     */
    private OffsetDateTime parseFreezeAt(String value) {
        if (value == null) return OffsetDateTime.now();
        OffsetDateTime freezeAt;
        try {
            freezeAt = OffsetDateTime.parse(value);
        } catch (Exception ignored) {
            throw ApiException.conflict("封榜截断时间格式无效");
        }
        if (freezeAt.isAfter(OffsetDateTime.now())) {
            throw ApiException.conflict("封榜截断时间不能晚于当前时间");
        }
        return freezeAt;
    }

    // v2: 注册入口仅用于 virtual=true(虚拟参赛);普通报名已取消
    @Transactional
    public ContestView register(Long userId, boolean canManageAll, String contestId, boolean virtual, String password) {
        if (userId == null) throw ApiException.unauthorized();
        if (!virtual) {
            throw new ApiException(ErrorCode.CONTEST_REGISTRATION_NOT_REQUIRED, "当前版本无需报名，请直接进入比赛");
        }
        ContestEntity contest = mustContest(contestId);
        if (Boolean.TRUE.equals(contest.getExamMode())) {
            throw ApiException.forbidden("考试模式不支持虚拟参赛");
        }
        if (ContestAccess.isManager(userId, canManageAll, contest)) {
            throw ApiException.forbidden("管理员无需参加虚拟赛，比赛题提交将作为验题提交");
        }
        ensureVisible(userId, false, contest);
        ensureCanJoinVirtual(userId, contest);
        ensurePasswordIfNeeded(contest, password, false);

        ContestRegistrationEntity existed = findRegistration(contestId, userId, true);
        long durationMinutes = 180;
        if (contest.getStartAt() != null && contest.getEndAt() != null) {
            durationMinutes = Math.max(1, java.time.Duration.between(contest.getStartAt(), contest.getEndAt()).toMinutes());
        }
        OffsetDateTime start = OffsetDateTime.now();
        if (existed != null) {
            // 重复虚拟参赛：重置窗口覆盖上次虚拟成绩（业界标准：重新开始，提交历史保留）
            existed.setVirtualStartAt(start);
            existed.setVirtualEndAt(start.plusMinutes(durationMinutes));
            contestRegistrationMapper.updateById(existed);
        } else {
            ContestRegistrationEntity reg = new ContestRegistrationEntity();
            reg.setContestId(contestId);
            reg.setUserId(userId);
            reg.setVirtual(true);
            reg.setRegisteredAt(start);
            reg.setVirtualStartAt(start);
            reg.setVirtualEndAt(start.plusMinutes(durationMinutes));
            try {
                contestRegistrationMapper.insert(reg);
            } catch (org.springframework.dao.DuplicateKeyException ignored) {
                // 并发双击「开始虚拟赛」：唯一索引 uq_contest_registrations_contest_user_virtual 兜底，
                // 另一请求已插入同一条记录，此处忽略；refreshVirtualTrack 自行重查权威记录。
            }
        }
        // 新窗口下旧虚拟提交会被过滤，立即刷新该用户虚拟榜行，避免榜上残留上一次虚拟成绩
        contestStandingService.refreshVirtualTrack(contestId, userId);
        return toView(contest, userId, false, false);
    }

    /** @deprecated v2 无报名;取消报名入口已移除 */
    @Transactional
    @Deprecated
    public ContestView unregister(Long userId, String contestId) {
        throw new ApiException(ErrorCode.CONTEST_REGISTRATION_NOT_REQUIRED, "当前版本无需报名");
    }

    // v2: 免报名,进入即参赛;仅需检查 phase 和口令
    @Transactional
    public ContestView enter(Long userId, boolean canManageAll, String contestId, String password) {
        if (userId == null) throw ApiException.unauthorized();
        ContestEntity contest = mustContest(contestId);
        if (ContestAccess.isManager(userId, canManageAll, contest)) {
            throw ApiException.forbidden("管理员无需进入比赛，比赛题提交将作为验题提交");
        }
        ensureVisible(userId, false, contest);
        ensurePasswordIfNeeded(contest, password, false);

        String phase = derivePhase(contest);
        if ("archived".equals(phase)) {
            throw new ApiException(ErrorCode.CONFLICT, "比赛已归档，不可进入");
        }
        if ("ended".equals(phase)) {
            throw new ApiException(ErrorCode.CONFLICT, "比赛已结束，可尝试虚拟参赛");
        }
        // waiting/running 均可进入:首次进入自动创建正式报名记录
        ContestRegistrationEntity official = findRegistration(contestId, userId, false);
        if (official == null) {
            ContestRegistrationEntity reg = new ContestRegistrationEntity();
            reg.setContestId(contestId);
            reg.setUserId(userId);
            reg.setVirtual(false);
            reg.setRegisteredAt(OffsetDateTime.now());
            try {
                contestRegistrationMapper.insert(reg);
                contest.setParticipants(countOfficialParticipants(contestId));
                contestMapper.updateById(contest);
            } catch (org.springframework.dao.DuplicateKeyException ignored) {
                // 并发进入：唯一索引 uq_contest_registrations_contest_user_virtual 兜底，
                // 另一请求已插入 official 记录，忽略本次（participants 由对方更新）。
            }
        }
        return toView(contest, userId, false, false);
    }

    @Transactional
    public ContestView extend(Long userId, boolean canManageAll, String contestId, Map<String, Object> body) {
        ContestEntity contest = mustContest(contestId);
        ensureManage(userId, canManageAll, contest);
        String phase = derivePhase(contest);
        // v2: 仅 running/waiting 可加时;ended/archived 不可
        if ("ended".equals(phase) || "archived".equals(phase)) {
            throw new ApiException(ErrorCode.CONFLICT, "已结束或已归档比赛不可加时");
        }
        Integer minutes = intOrNull(body == null ? null : body.get("minutes"));
        if (minutes == null || minutes <= 0) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "加时分钟数必须为正整数");
        }
        if (minutes > 24 * 60) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "单次加时不能超过 24 小时");
        }
        contest.setEndAt(contest.getEndAt().plusMinutes(minutes));
        contestMapper.updateById(contest);
        contestAuditService.record(userId, contestId, "extend", Map.of(
                "minutes", minutes,
                "endAt", contest.getEndAt().toString(),
                "notice", body == null ? "" : String.valueOf(body.getOrDefault("notice", ""))
        ));
        return toView(contest, userId, canManageAll, true);
    }

    @Transactional
    public ContestView finalizeContest(Long userId, boolean canManageAll, String contestId) {
        ContestEntity contest = mustContest(contestId);
        // 行锁串行化并发 finalize（P0-6）：第二个请求在 FOR UPDATE 处排队，
        // 拿到锁后重读可看到第一个请求已提交的 finalized 标记，直接幂等返回。
        contestMapper.lockById(contestId);
        contest = mustContest(contestId); // 锁后重读最新数据
        ensureManage(userId, canManageAll, contest);
        if (!"ended".equals(derivePhase(contest))) {
            throw new ApiException(ErrorCode.CONFLICT, "仅已结束比赛可终榜确认");
        }
        if (isFinalized(contest)) {
            return toView(contest, userId, canManageAll, true);
        }
        if (ContestAccess.freezeActive(contest)) {
            ContestAccess.setFreezeActive(contest, false);
            contestStandingService.markFrozen(contestId, false);
            contestStandingService.recomputeContest(contest);
        } else {
            contestStandingService.recomputeContest(contest);
        }
        Map<String, Object> competitive = contest.getCompetitiveConfig() == null
                ? new LinkedHashMap<>()
                : new LinkedHashMap<>(contest.getCompetitiveConfig());
        competitive.put("finalized", true);
        competitive.put("finalizedAt", OffsetDateTime.now().toString());
        competitive.put("finalizedBy", userId);
        contest.setCompetitiveConfig(competitive);
        contest.setLifecycleStatus("ended");
        contestMapper.updateById(contest);
        if (Boolean.TRUE.equals(contest.getRated())) {
            settleRating(contest);
        }
        contestAuditService.record(userId, contestId, "finalize", Map.of(
                "rated", Boolean.TRUE.equals(contest.getRated()),
                "ratingSettled", bool(contest.getCompetitiveConfig() == null ? null : contest.getCompetitiveConfig().get("ratingSettled"), false)
        ));
        return toView(contest, userId, canManageAll, true);
    }

    @Transactional
    public ContestView copyContest(Long userId, boolean canManageAll, String contestId) {
        if (userId == null) throw ApiException.unauthorized();
        ContestEntity source = mustContest(contestId);
        ensureVisible(userId, canManageAll, source);
        ContestEntity entity = new ContestEntity();
        entity.setId(newContestId());
        entity.setCreatorId(userId);
        entity.setLifecycleStatus("waiting"); // v2: 创建即 waiting,无 draft
        entity.setParticipants(0);
        entity.setFrozen(false);
        entity.setSlug(null);
        entity.setTitle((source.getTitle() == null ? "比赛" : source.getTitle()) + " (副本)");
        entity.setDescription(source.getDescription());
        entity.setTagline(source.getTagline());
        entity.setDifficultyLevel(source.getDifficultyLevel());
        entity.setDifficultyText(source.getDifficultyText());
        entity.setFormat(normalizeFormat(source.getFormat()));
        entity.setVisibility(source.getVisibility());
        entity.setPassword(source.getPassword());
        OffsetDateTime now = OffsetDateTime.now();
        // P1-9 防御: 源时间窗理论 NOT NULL(17 修正 B)，但防历史脏数据 NPE —— null 时按 2h 默认时长
        OffsetDateTime srcStart = source.getStartAt() == null ? now : source.getStartAt();
        OffsetDateTime srcEnd = source.getEndAt() == null ? now.plusHours(2) : source.getEndAt();
        long durationMinutes = Math.max(30, ChronoUnit.MINUTES.between(srcStart, srcEnd));
        entity.setStartAt(now.plusDays(1).truncatedTo(ChronoUnit.MINUTES));
        entity.setEndAt(entity.getStartAt().plusMinutes(durationMinutes));
        // v2: 复制比赛沿用免报名(/requireRegistration/registrationOpenAt/allowLateJoin 列已 drop)
        entity.setExamMode(Boolean.TRUE.equals(source.getExamMode()));
        entity.setAllowVirtual(Boolean.TRUE.equals(source.getExamMode()) ? false : source.getAllowVirtual());
        entity.setRated(false);
        Map<String, Object> competitive = source.getCompetitiveConfig() == null
                ? new LinkedHashMap<>()
                : new LinkedHashMap<>(source.getCompetitiveConfig());
        competitive.remove("finalized");
        competitive.remove("finalizedAt");
        competitive.remove("finalizedBy");
        competitive.remove("ratingSettled");
        Map<String, Object> copiedFreeze = competitive.get("freeze") instanceof Map<?, ?> rawFreeze
                ? copyMap(rawFreeze)
                : new LinkedHashMap<>();
        copiedFreeze.put("active", false);
        copiedFreeze.put("autoTriggeredAt", null);
        competitive.put("freeze", copiedFreeze);
        entity.setCompetitiveConfig(ContestCompetitiveConfig.normalize(competitive));
        contestMapper.insert(entity);

        List<ContextProblemEntity> refs = listContestRefs(List.of(contestId)).getOrDefault(contestId, List.of());
        for (ContextProblemEntity ref : refs) {
            ProblemEntity origin = problemMapper.selectById(ref.getProblemId());
            if (origin == null) continue;
            ProblemEntity cloned = cloneProblemForContest(origin, userId, entity.getId());
            if (origin.getOriginProblemId() != null) {
                cloned.setOriginProblemId(origin.getOriginProblemId());
            }
            cloned.setId(allocateProblemId());
            problemMapper.insert(cloned);
            ContextProblemEntity next = new ContextProblemEntity();
            next.setId(newContextProblemId());
            next.setContextType("contest");
            next.setContextId(entity.getId());
            next.setProblemId(cloned.getId());
            next.setLabel(ref.getLabel());
            next.setAliasTitle(ref.getAliasTitle());
            next.setReleased(false);
            next.setScore(ref.getScore() != null ? ref.getScore() : contestProblemScoreSyncService.deriveScore(cloned));
            next.setWeight(ref.getWeight() != null ? ref.getWeight() : defaultWeight(entity));
            next.setSnapshotTestcaseVersion(cloned.getTestcaseVersion());
            next.setCreatedBy(userId);
            contextProblemMapper.insert(next);
        }
        return toView(entity, userId, canManageAll, true);
    }

    @Transactional
    public ContestView importFromAsset(Long userId, boolean canManageAll, String contestId, Map<String, Object> body) {
        ContestEntity contest = mustContest(contestId);
        ensureManage(userId, canManageAll, contest);
        Integer assetProblemId = normalizeProblemId(body.get("assetProblemId"));
        if (assetProblemId == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "缺少 assetProblemId");
        }
        ProblemEntity source = problemMapper.selectById(assetProblemId);
        if (source == null || !"asset".equals(source.getKind())) {
            throw ApiException.notFound("题库题不存在");
        }
        ensurePracticeModeMatchesContest(contest, source);
        String label = normalizeLabel(str(body, "label", nextContestLabel(contestId)));
        ensureLabelAvailable(contestId, label, null);
        ProblemEntity cloned = cloneProblemForContest(source, userId, contestId);
        cloned.setId(allocateProblemId());
        problemMapper.insert(cloned);
        ContextProblemEntity ref = new ContextProblemEntity();
        ref.setId(newContextProblemId());
        ref.setContextType("contest");
        ref.setContextId(contestId);
        ref.setProblemId(cloned.getId());
        ref.setLabel(label);
        ref.setAliasTitle(str(body, "aliasTitle", null));
        ref.setReleased(defaultReleasedForContest(contest));
        ref.setScore(contestProblemScoreSyncService.deriveScore(cloned));
        ref.setWeight(intOrDefault(body.get("weight"), defaultWeight(contest)));
        ref.setSnapshotTestcaseVersion(cloned.getTestcaseVersion());
        ref.setCreatedBy(userId);
        contextProblemMapper.insert(ref);
        return toView(contestId, userId, canManageAll, true);
    }

    @Transactional
    public ContestView createContestProblem(Long userId, boolean canManageAll, String contestId, Map<String, Object> body) {
        ContestEntity contest = mustContest(contestId);
        ensureManage(userId, canManageAll, contest);
        String label = normalizeLabel(str(body, "label", nextContestLabel(contestId)));
        ensureLabelAvailable(contestId, label, null);
        ProblemEntity problem = new ProblemEntity();
        problem.setTitle(str(body, "title", "未命名比赛题"));
        problem.setType(normalizeProblemType(str(body, "type", "program")));
        problem.setDifficulty(normalizeDifficulty(str(body, "difficulty", "mid")));
        problem.setKind("context");
        problem.setOwnerType("admin");
        problem.setOwnerId(userId);
        problem.setAssetScope(null);
        problem.setStatus("draft");
        problem.setReviewStatus("none");
        problem.setVisibility("contest");
        problem.setCreatorId(userId);
        problem.setSourceContextType("contest");
        problem.setSourceContextId(contestId);
        problem.setOriginProblemId(normalizeProblemId(body.get("originProblemId")));
        problem.setTagIds(List.of());
        problem.setSource(str(body, "source", "比赛内创建"));
        problem.setPracticeMode(contestPracticeMode(contest));
        problem.setStatement(str(body, "statement", ""));
        problem.setInputDescription(str(body, "inputDescription", ""));
        problem.setOutputDescription(str(body, "outputDescription", ""));
        problem.setSampleInput(str(body, "sampleInput", ""));
        problem.setSampleOutput(str(body, "sampleOutput", ""));
        problem.setSamples(List.of());
        problem.setConstraints(str(body, "constraints", ""));
        problem.setTimeLimitMs(intOrDefault(body.get("timeLimitMs"), 1000));
        problem.setMemoryLimitMb(intOrDefault(body.get("memoryLimitMb"), 256));
        problem.setTestcaseVersion(1);
        problem.setJudgeConfig(new HashMap<>());
        problem.setId(allocateProblemId());
        problemMapper.insert(problem);

        ContextProblemEntity ref = new ContextProblemEntity();
        ref.setId(newContextProblemId());
        ref.setContextType("contest");
        ref.setContextId(contestId);
        ref.setProblemId(problem.getId());
        ref.setLabel(label);
        ref.setAliasTitle(str(body, "aliasTitle", null));
        ref.setReleased(defaultReleasedForContest(contest));
        ref.setScore(contestProblemScoreSyncService.deriveScore(problem));
        ref.setWeight(intOrDefault(body.get("weight"), defaultWeight(contest)));
        ref.setSnapshotTestcaseVersion(problem.getTestcaseVersion());
        ref.setCreatedBy(userId);
        contextProblemMapper.insert(ref);
        return toView(contestId, userId, canManageAll, true);
    }

    @Transactional
    public ContestView updateContestProblem(Long userId, boolean canManageAll, String contestId, Integer problemId, Map<String, Object> patch) {
        ContestEntity contest = mustContest(contestId);
        ensureManage(userId, canManageAll, contest);
        ContextProblemEntity ref = mustContestProblem(contestId, problemId);
        if (patch.containsKey("label")) {
            String label = normalizeLabel(str(patch, "label", ref.getLabel()));
            ensureLabelAvailable(contestId, label, problemId);
            ref.setLabel(label);
        }
        if (patch.containsKey("aliasTitle")) ref.setAliasTitle(str(patch, "aliasTitle", ref.getAliasTitle()));
        if (patch.containsKey("score")) {
            throw new ApiException(ErrorCode.CONFLICT, "比赛题分值由题目本身决定，不支持单独修改");
        }
        if (patch.containsKey("released")) ref.setReleased(bool(patch.get("released"), Boolean.TRUE.equals(ref.getReleased())));
        if (patch.containsKey("weight")) ref.setWeight(intOrDefault(patch.get("weight"), ref.getWeight() == null ? defaultWeight(contest) : ref.getWeight()));
        contextProblemMapper.updateById(ref);
        return toView(contestId, userId, canManageAll, true);
    }

    @Transactional
    public ContestView removeContestProblem(Long userId, boolean canManageAll, String contestId, Integer problemId) {
        ContestEntity contest = mustContest(contestId);
        ensureManage(userId, canManageAll, contest);
        ContextProblemEntity ref = mustContestProblem(contestId, problemId);
        contextProblemMapper.deleteById(ref.getId());
        ProblemEntity problem = problemMapper.selectById(problemId);
        if (problem != null
                && "context".equals(problem.getKind())
                && "contest".equals(problem.getSourceContextType())
                && contestId.equals(problem.getSourceContextId())) {
            problemMapper.deleteById(problemId);
        }
        return toView(contestId, userId, canManageAll, true);
    }

    private ContestView toView(String contestId, Long userId, boolean canManageAll, boolean includeHiddenProblems) {
        return toView(mustContest(contestId), userId, canManageAll, includeHiddenProblems);
    }

    private ContestView toOverviewView(ContestEntity contest, Long userId, boolean canManageAll) {
        ContestAccessDecision decision = contestPermissionService.decide(userId, canManageAll, contest);
        ContestView.AccessFlags access = buildAccessFlags(contest, userId, decision.manager(),
                decision.officialParticipant(), decision.virtualParticipant(), decision.virtualRegistration(),
                decision.canReadContent(), decision.courseMember());
        Long problemCount = contextProblemMapper.selectCount(Wrappers.lambdaQuery(ContextProblemEntity.class)
                .eq(ContextProblemEntity::getContextType, "contest")
                .eq(ContextProblemEntity::getContextId, contest.getId()));
        ContestView view = ContestView.overview(contest, access, problemCount == null ? 0 : problemCount.intValue(), decision.manager());
        view.setFavorited(userId != null && favoriteService.isFavorite(userId, "contest", contest.getId()));
        return view;
    }

    private ContestView toView(ContestEntity contest, Long userId, boolean canManageAll, boolean includeHiddenProblems) {
        return toViews(List.of(contest), userId, canManageAll, includeHiddenProblems).getFirst();
    }

    /** 按 id 批量取比赛视图（我的收藏页用；含 favorited 状态） */
    public List<ContestView> listByIds(Long userId, boolean canManageAll, List<String> ids) {
        if (ids == null || ids.isEmpty()) return List.of();
        List<ContestEntity> contests = contestMapper.selectList(Wrappers.lambdaQuery(ContestEntity.class)
                .in(ContestEntity::getId, ids));
        return toViews(contests, userId, canManageAll, false).stream()
                .map(ContestService::sanitizeForFavorite)
                .toList();
    }

    /** 收藏列表精简：仅保留展示字段（title/format/status/时间/人数/problemCount 等），剥离全量题单/详细介绍/内部配置 */
    private static ContestView sanitizeForFavorite(ContestView v) {
        v.setDescription(null);
        v.setTagline(null);
        v.setProblems(null);
        v.setRegisteredUserIds(null);
        v.setCompetitive(null);
        v.setPassword(null);
        return v;
    }

    private List<ContestListItemView> toListItems(List<ContestEntity> contests, Long userId, boolean canManageAll) {
        if (contests.isEmpty()) return List.of();
        Map<String, Integer> problemCounts = new HashMap<>();
        contextProblemMapper.selectList(Wrappers.lambdaQuery(ContextProblemEntity.class)
                        .eq(ContextProblemEntity::getContextType, "contest")
                        .in(ContextProblemEntity::getContextId, contests.stream().map(ContestEntity::getId).toList()))
                .forEach(ref -> problemCounts.merge(ref.getContextId(), 1, Integer::sum));
        Map<String, ContestRegistrationEntity[]> myRegPairs = listMyRegistrationPairs(contests.stream().map(ContestEntity::getId).toList(), userId);
        Set<String> favIds = userId == null ? Set.of() : favoriteService.favoritedIds(userId, "contest",
                contests.stream().map(ContestEntity::getId).toList());
        // 批量取创建者信息（管理端列表展示作者）
        List<Long> creatorIds = contests.stream().map(ContestEntity::getCreatorId).filter(Objects::nonNull).distinct().toList();
        Map<Long, UserEntity> creators = creatorIds.isEmpty() ? Map.of() : userMapper.selectBatchIds(creatorIds).stream()
                .collect(Collectors.toMap(UserEntity::getId, Function.identity()));
        List<ContestListItemView> views = new ArrayList<>(contests.size());
        for (ContestEntity contest : contests) {
            ContestAccessDecision decision = contestPermissionService.decide(userId, canManageAll, contest);
            ContestRegistrationEntity[] pair = myRegPairs.get(contest.getId());
            ContestRegistrationEntity officialReg = pair == null ? null : pair[0];
            ContestRegistrationEntity virtualReg = pair == null ? null : pair[1];
            ContestView.AccessFlags access = buildAccessFlags(contest, userId, decision.manager(),
                    officialReg != null, virtualReg != null, virtualReg, decision.canReadContent(), decision.courseMember());
            ContestListItemView item = ContestListItemView.from(contest, access, problemCounts.getOrDefault(contest.getId(), 0));
            item.setFavorited(favIds.contains(contest.getId()));
            if (contest.getCreatorId() != null) {
                UserEntity creator = creators.get(contest.getCreatorId());
                item.setCreatorName(creator == null ? null : userDisplayName(creator));
            }
            views.add(item);
        }
        return views;
    }

    /** 用户显示名：realName → handle → username */
    private String userDisplayName(UserEntity user) {
        if (user == null) return null;
        if (user.getRealName() != null && !user.getRealName().isBlank()) return user.getRealName();
        if (user.getHandle() != null && !user.getHandle().isBlank()) return user.getHandle();
        return user.getUsername();
    }

    private List<ContestView> toViews(List<ContestEntity> contests, Long userId, boolean canManageAll, boolean includeHiddenProblems) {
        if (contests.isEmpty()) return List.of();
        Map<String, List<ContextProblemEntity>> refsByContest = listContestRefs(contests.stream().map(ContestEntity::getId).toList());
        Map<Integer, ProblemEntity> problemMap = loadProblemMap(refsByContest.values().stream()
                .flatMap(Collection::stream)
                .map(ContextProblemEntity::getProblemId)
                .filter(Objects::nonNull)
                .toList());
        Map<String, List<String>> officialRegistrations = listOfficialRegistrations(contests.stream().map(ContestEntity::getId).toList());
        Map<String, ContestRegistrationEntity[]> myRegPairs = listMyRegistrationPairs(contests.stream().map(ContestEntity::getId).toList(), userId);
        Set<String> favIds = userId == null ? Set.of() : favoriteService.favoritedIds(userId, "contest",
                contests.stream().map(ContestEntity::getId).toList());
        List<ContestView> views = new ArrayList<>(contests.size());
        for (ContestEntity contest : contests) {
            ContestAccessDecision decision = contestPermissionService.decide(userId, canManageAll, contest);
            boolean isManager = decision.manager();
            boolean canSeeAllProblems = includeHiddenProblems || isManager;
            ContestRegistrationEntity[] pair = myRegPairs.get(contest.getId());
            ContestRegistrationEntity officialReg = pair == null ? null : pair[0];
            ContestRegistrationEntity virtualReg = pair == null ? null : pair[1];
            boolean registeredOfficial = officialReg != null;
            boolean registeredVirtual = virtualReg != null;
            // 展示优先：已发起虚拟时显示虚拟会话，否则正式报名
            ContestRegistrationEntity displayReg = registeredVirtual ? virtualReg : officialReg;
            boolean canReadContent = decision.canReadContent();
            boolean canViewProblems = canReadContent && (isManager || canViewProblems(contest, registeredOfficial, registeredVirtual, decision.courseMember()));
            List<ContestView.ContestProblemRefView> items = List.of();
            if (canViewProblems) {
                List<ContextProblemEntity> refs = refsByContest.getOrDefault(contest.getId(), List.of());
                // released 用于分时放题：仅当存在“部分放出”时才对学生隐藏未放出题。
                // 若比赛已非草稿且全部未放出（常见于未走 publish 的历史数据），则对学生可见，避免“配置了题但前端空白”。
                boolean selectiveRelease = refs.stream().anyMatch(ref -> Boolean.TRUE.equals(ref.getReleased()))
                        && refs.stream().anyMatch(ref -> !Boolean.TRUE.equals(ref.getReleased()));
                String lifecycle = contest.getLifecycleStatus();
                boolean publishedLifecycle = lifecycle != null
                        && !"waiting".equals(lifecycle)
                        && !"archived".equals(lifecycle);
                items = refs.stream()
                        .filter(ref -> canSeeAllProblems
                                || Boolean.TRUE.equals(ref.getReleased())
                                || (publishedLifecycle && !selectiveRelease))
                        .map(ref -> ContestView.ContestProblemRefView.from(ref, problemMap.get(ref.getProblemId()), ref.getScore()))
                        .toList();
            }
            // v2 移除 MyRegistration;虚拟参赛状态由 access.canJoinVirtual 体现
            ContestView.AccessFlags access = buildAccessFlags(contest, userId, isManager, registeredOfficial,
                    registeredVirtual, virtualReg, canReadContent, decision.courseMember());
            ContestView view = ContestView.from(
                    contest,
                    items,
                    officialRegistrations.getOrDefault(contest.getId(), List.of()),
                    access,
                    isManager,
                    canReadContent);
            // 题目总数（题单引用数）始终返回：未开始/无查看权限时仅展示数量，不泄露题目内容
            view.setProblemCount(refsByContest.getOrDefault(contest.getId(), List.of()).size());
            view.setFavorited(favIds.contains(contest.getId()));
            views.add(view);
        }
        return views;
    }

    private Map<String, List<ContextProblemEntity>> listContestRefs(List<String> contestIds) {
        if (contestIds.isEmpty()) return Map.of();
        List<ContextProblemEntity> rows = contextProblemMapper.selectList(Wrappers.lambdaQuery(ContextProblemEntity.class)
                .eq(ContextProblemEntity::getContextType, "contest")
                .in(ContextProblemEntity::getContextId, contestIds)
                .orderByAsc(ContextProblemEntity::getLabel));
        Map<String, List<ContextProblemEntity>> map = new LinkedHashMap<>();
        for (ContextProblemEntity row : rows) {
            map.computeIfAbsent(row.getContextId(), key -> new ArrayList<>()).add(row);
        }
        return map;
    }

    private Map<Integer, ProblemEntity> loadProblemMap(List<Integer> problemIds) {
        if (problemIds.isEmpty()) return Map.of();
        return problemMapper.selectBatchIds(problemIds).stream()
                .filter(Objects::nonNull)
                .collect(Collectors.toMap(ProblemEntity::getId, p -> p, (a, b) -> a));
    }


    private ContestEntity mustContest(String contestId) {
        ContestEntity contest = contestMapper.selectById(contestId);
        if (contest == null) throw ApiException.notFound("比赛不存在");
        return contest;
    }

    private ContextProblemEntity mustContestProblem(String contestId, Integer problemId) {
        ContextProblemEntity ref = contextProblemMapper.selectOne(Wrappers.lambdaQuery(ContextProblemEntity.class)
                .eq(ContextProblemEntity::getContextType, "contest")
                .eq(ContextProblemEntity::getContextId, contestId)
                .eq(ContextProblemEntity::getProblemId, problemId));
        if (ref == null) throw ApiException.notFound("比赛题不存在");
        return ref;
    }


    private Map<String, List<String>> listOfficialRegistrations(List<String> contestIds) {
        if (contestIds.isEmpty()) return Map.of();
        List<ContestRegistrationEntity> rows = contestRegistrationMapper.selectList(Wrappers.lambdaQuery(ContestRegistrationEntity.class)
                .in(ContestRegistrationEntity::getContestId, contestIds)
                .eq(ContestRegistrationEntity::getVirtual, false)
                .orderByAsc(ContestRegistrationEntity::getRegisteredAt));
        Map<String, List<String>> map = new HashMap<>();
        for (ContestRegistrationEntity row : rows) {
            map.computeIfAbsent(row.getContestId(), key -> new ArrayList<>()).add(String.valueOf(row.getUserId()));
        }
        return map;
    }

    private Map<String, ContestRegistrationEntity> listMyRegistrations(List<String> contestIds, Long userId) {
        Map<String, ContestRegistrationEntity[]> both = listMyRegistrationPairs(contestIds, userId);
        Map<String, ContestRegistrationEntity> map = new HashMap<>();
        for (Map.Entry<String, ContestRegistrationEntity[]> e : both.entrySet()) {
            ContestRegistrationEntity official = e.getValue()[0];
            ContestRegistrationEntity virtual = e.getValue()[1];
            map.put(e.getKey(), official != null ? official : virtual);
        }
        return map;
    }

    /** [0]=official, [1]=virtual */
    private Map<String, ContestRegistrationEntity[]> listMyRegistrationPairs(List<String> contestIds, Long userId) {
        if (userId == null || contestIds.isEmpty()) return Map.of();
        List<ContestRegistrationEntity> rows = contestRegistrationMapper.selectList(Wrappers.lambdaQuery(ContestRegistrationEntity.class)
                .in(ContestRegistrationEntity::getContestId, contestIds)
                .eq(ContestRegistrationEntity::getUserId, userId)
                .orderByAsc(ContestRegistrationEntity::getRegisteredAt));
        Map<String, ContestRegistrationEntity[]> map = new HashMap<>();
        for (ContestRegistrationEntity row : rows) {
            ContestRegistrationEntity[] pair = map.computeIfAbsent(row.getContestId(), key -> new ContestRegistrationEntity[2]);
            if (Boolean.TRUE.equals(row.getVirtual())) pair[1] = row;
            else pair[0] = row;
        }
        return map;
    }

    private ContestRegistrationEntity findRegistration(String contestId, Long userId, boolean virtual) {
        if (userId == null || contestId == null) return null;
        return contestRegistrationMapper.selectOne(Wrappers.lambdaQuery(ContestRegistrationEntity.class)
                .eq(ContestRegistrationEntity::getContestId, contestId)
                .eq(ContestRegistrationEntity::getUserId, userId)
                .eq(ContestRegistrationEntity::getVirtual, virtual));
    }

    private int countOfficialParticipants(String contestId) {
        Long count = contestRegistrationMapper.selectCount(Wrappers.lambdaQuery(ContestRegistrationEntity.class)
                .eq(ContestRegistrationEntity::getContestId, contestId)
                .eq(ContestRegistrationEntity::getVirtual, false));
        return count == null ? 0 : count.intValue();
    }

    public boolean isParticipant(Long userId, ContestEntity contest) {
        if (userId == null || contest == null) return false;
        if (Objects.equals(contest.getCreatorId(), userId)) return true;
        return findRegistration(contest.getId(), userId, false) != null
                || findRegistration(contest.getId(), userId, true) != null;
    }

    public boolean isOfficialParticipant(Long userId, String contestId) {
        if (userId == null || contestId == null) return false;
        return findRegistration(contestId, userId, false) != null;
    }

    // v2: 免报名,进入即参赛;移除 canRegister 和 requireReg 检查
    private ContestView.AccessFlags buildAccessFlags(ContestEntity contest, Long userId, boolean isManager,
                                                     boolean registeredOfficial, boolean registeredVirtual,
                                                     ContestRegistrationEntity virtualReg, boolean canReadContent,
                                                     boolean courseMember) {
        String phase = derivePhase(contest);
        boolean canEnter = false;
        boolean canJoinVirtual = false;
        boolean canViewProblems = canReadContent && (isManager || canViewProblems(contest, registeredOfficial, registeredVirtual, courseMember));
        boolean canSubmit = false;
        String reason = null;
        boolean virtualActive = isVirtualWindowActive(virtualReg);

        if (userId == null) {
            reason = "登录后可进入比赛";
        } else if (isManager) {
            canViewProblems = true;
            canSubmit = "running".equals(phase) || virtualActive;
            canEnter = !"archived".equals(phase);
            // 管理员不能虚拟参赛（register 会拒绝"管理员无需参加虚拟赛"），不提供入口
            canJoinVirtual = false;
        } else {
            canEnter = canAttemptEnter(contest, registeredOfficial);
            canJoinVirtual = canAttemptVirtual(contest);
            if (registeredVirtual) {
                // 虚拟参赛：按个人时间窗决定是否可提交
                canSubmit = canViewProblems && virtualActive;
                if (!virtualActive) {
                    reason = virtualWindowReason(virtualReg);
                }
            } else {
                canSubmit = canViewProblems && registeredOfficial && "running".equals(phase);
            }
            if (!canReadContent) {
                if ("password".equals(contest.getVisibility()) && !registeredOfficial && !registeredVirtual) {
                    reason = "请输入比赛口令并成功进入比赛后查看内容";
                } else if ("public".equals(contest.getVisibility()) && !registeredOfficial && !registeredVirtual) {
                    reason = "请先参加比赛后查看内容";
                }
            } else if (!canViewProblems) {
                if ("password".equals(contest.getVisibility()) && !registeredOfficial && !registeredVirtual) {
                    reason = "请输入比赛口令并成功进入比赛后查看内容";
                } else if ("public".equals(contest.getVisibility()) && !registeredOfficial && !registeredVirtual) {
                    reason = "请先参加比赛后查看题目";
                } else if ("waiting".equals(phase)) reason = "比赛尚未开始";
                else if ("ended".equals(phase) && !registeredVirtual) reason = "比赛已结束";
            } else if (registeredVirtual && !virtualActive && reason == null) {
                reason = virtualWindowReason(virtualReg);
            }
        }

        boolean hasEntered = registeredOfficial || registeredVirtual;
        return ContestView.AccessFlags.builder()
                .canViewContent(canReadContent)
                .canViewProblems(canViewProblems)
                .canSubmit(canSubmit)
                .canEnter(canEnter)
                .canJoinVirtual(canJoinVirtual)
                .canManage(isManager)
                .hasEntered(hasEntered)
                .virtualParticipant(registeredVirtual)
                .virtualStartAt(virtualReg != null && virtualReg.getVirtualStartAt() != null
                        ? virtualReg.getVirtualStartAt().toString() : null)
                .virtualEndAt(virtualReg != null && virtualReg.getVirtualEndAt() != null
                        ? virtualReg.getVirtualEndAt().toString() : null)
                .reason(reason)
                .build();
    }

    private boolean isVirtualWindowActive(ContestRegistrationEntity virtualReg) {
        if (virtualReg == null) return false;
        OffsetDateTime now = OffsetDateTime.now();
        OffsetDateTime vs = virtualReg.getVirtualStartAt();
        OffsetDateTime ve = virtualReg.getVirtualEndAt();
        if (vs != null && now.isBefore(vs)) return false;
        if (ve != null && !now.isBefore(ve)) return false;
        return true;
    }

    private String virtualWindowReason(ContestRegistrationEntity virtualReg) {
        if (virtualReg == null) return "尚未发起虚拟参赛";
        OffsetDateTime now = OffsetDateTime.now();
        OffsetDateTime vs = virtualReg.getVirtualStartAt();
        OffsetDateTime ve = virtualReg.getVirtualEndAt();
        if (vs != null && now.isBefore(vs)) return "虚拟赛尚未开始";
        if (ve != null && !now.isBefore(ve)) return "虚拟赛已结束";
        return null;
    }

    // v2: 免报名,waiting 不可看题(比赛未开始),running/ended 看题规则简化
    // courseMember: 课程活动（作业/考试）学生 = 课程成员，免比赛报名，结束后可回顾题目
    private boolean canViewProblems(ContestEntity contest, boolean registeredOfficial, boolean registeredVirtual, boolean courseMember) {
        String phase = derivePhase(contest);
        if ("archived".equals(phase)) return false;
        if ("waiting".equals(phase)) return false; // 未开始不可看题
        if ("ended".equals(phase)) {
            // 参赛者可回顾;课程活动成员可回顾;非参赛者不可看(已结束无意义)
            return registeredOfficial || registeredVirtual || courseMember;
        }
        return true; // running:所有有权可见者看题
    }

    /** @deprecated v2 无报名;保留空实现避免旧引用炸裂 */
    private boolean canAttemptRegister(ContestEntity contest, boolean alreadyOfficial) {
        return false;
    }

    private boolean canAttemptEnter(ContestEntity contest, boolean alreadyOfficial) {
        // v2: 免报名;ends/archived 不可进入(ends 走 virtual);其余都可
        String phase = derivePhase(contest);
        return "waiting".equals(phase) || "running".equals(phase);
    }

    private boolean canAttemptVirtual(ContestEntity contest) {
        // 业界标准（Codeforces）：赛后可重复虚拟参赛，每次重新计时覆盖上次虚拟成绩
        if (!Boolean.TRUE.equals(contest.getAllowVirtual())) return false;
        return "ended".equals(derivePhase(contest));
    }

    /** @deprecated v2 无报名;仅 virtual=true 路径会走到,普通报名入口已移除 */
    private void ensureCanRegister(Long userId, ContestEntity contest, String password) {
        throw new ApiException(ErrorCode.CONTEST_REGISTRATION_NOT_REQUIRED, "当前版本无需报名，请直接进入比赛");
    }

    private void ensureCanJoinVirtual(Long userId, ContestEntity contest) {
        if (!Boolean.TRUE.equals(contest.getAllowVirtual())) {
            throw new ApiException(ErrorCode.CONFLICT, "当前比赛不允许虚拟参赛");
        }
        if (!"ended".equals(derivePhase(contest))) {
            throw new ApiException(ErrorCode.CONFLICT, "仅赛后可发起虚拟参赛");
        }
        if ("private".equals(contest.getVisibility())
                && !Objects.equals(contest.getCreatorId(), userId)) {
            throw ApiException.forbidden("无权参加该比赛");
        }
        // 允许重复虚拟参赛：已发起过则重置窗口覆盖上次成绩（业界标准）
    }

    private void ensurePasswordIfNeeded(ContestEntity contest, String password, boolean isManager) {
        if (isManager) return;
        if (!"password".equals(contest.getVisibility())) return;
        String stored = contest.getPassword();
        if (stored == null || stored.isBlank()) {
            throw new ApiException(ErrorCode.CONFLICT, "比赛口令尚未配置");
        }
        if (password == null || password.isBlank() || !passwordMatches(stored, password)) {
            throw new ApiException(ErrorCode.CONTEST_PASSWORD_WRONG, "比赛口令错误");
        }
    }

    private boolean passwordMatches(String stored, String raw) {
        if (stored == null || raw == null) return false;
        if (stored.startsWith("$") || stored.startsWith("{")) {
            try {
                return passwordEncoder.matches(raw, stored);
            } catch (Exception ex) {
                return false;
            }
        }
        return stored.equals(raw);
    }

    /** 供练习模块复用：校验（练习/比赛）口令是否正确。 */
    public boolean verifyPassword(String stored, String raw) {
        return passwordMatches(stored, raw);
    }

    /** @deprecated v2 免报名,always true */
    private boolean allowLateJoin(ContestEntity contest) {
        return true;
    }

    // v2: draft → waiting;衍生状态只有 waiting/running/ended/archived
    private String derivePhase(ContestEntity contest) {
        String lifecycle = contest.getLifecycleStatus();
        if ("archived".equals(lifecycle)) return "archived";
        OffsetDateTime now = OffsetDateTime.now();
        if (contest.getStartAt() != null && now.isBefore(contest.getStartAt())) return "waiting";
        if (contest.getEndAt() != null && !now.isBefore(contest.getEndAt())) return "ended";
        return "running";
    }

    private void ensureVisible(Long userId, boolean canManageAll, ContestEntity contest) {
        contestPermissionService.requireOverviewRead(contestPermissionService.decide(userId, canManageAll, contest));
    }


    private void ensureManage(Long userId, boolean canManageAll, ContestEntity contest) {
        ContestAccess.ensureManage(userId, canManageAll, contest);
    }

    private boolean isManager(Long userId, boolean canManageAll, ContestEntity contest) {
        return ContestAccess.isManager(userId, canManageAll, contest);
    }

    
    public Map<String, Object> preflight(Long userId, boolean canManageAll, String contestId) {
        ContestEntity contest = mustContest(contestId);
        ensureManage(userId, canManageAll, contest);
        List<ContextProblemEntity> refs = listContestRefs(List.of(contestId)).getOrDefault(contestId, List.of());
        Map<Integer, ProblemEntity> problemMap = loadProblemMap(refs.stream().map(ContextProblemEntity::getProblemId).toList());
        List<Map<String, Object>> checks = new ArrayList<>();
        List<String> missing = new ArrayList<>();
        int released = 0;
        for (ContextProblemEntity ref : refs) {
            ProblemEntity p = problemMap.get(ref.getProblemId());
            List<String> issues = new ArrayList<>();
            if (p == null) issues.add("题目不存在");
            else {
                if (blank(p.getTitle())) issues.add("缺少标题");
                if (blank(p.getStatement())) issues.add("缺少题面");
                if (blank(p.getTestcaseId())) issues.add("未绑定测试数据");
                if (p.getTimeLimitMs() == null || p.getTimeLimitMs() <= 0) issues.add("时间限制无效");
                if (p.getMemoryLimitMb() == null || p.getMemoryLimitMb() <= 0) issues.add("内存限制无效");
            }
            if (Boolean.TRUE.equals(ref.getReleased())) released += 1;
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("label", ref.getLabel());
            row.put("problemId", ref.getProblemId() == null ? null : ("P" + ref.getProblemId()));
            row.put("released", Boolean.TRUE.equals(ref.getReleased()));
            row.put("ok", issues.isEmpty());
            row.put("issues", issues);
            checks.add(row);
            if (!issues.isEmpty()) {
                missing.add(ref.getLabel() + ": " + String.join("；", issues));
            }
        }
        if (refs.isEmpty()) missing.add("至少需要配置 1 道赛题");
        try {
            validateContestWindow(contest.getStartAt(), contest.getEndAt());
            checks.add(Map.of("label", "_window", "ok", true, "issues", List.of()));
        } catch (ApiException ex) {
            missing.add(ex.getMessage() == null ? "比赛时间不合法" : ex.getMessage());
            checks.add(Map.of("label", "_window", "ok", false, "issues", List.of(ex.getMessage() == null ? "比赛时间不合法" : ex.getMessage())));
        }
        try {
            validateVisibility(contest);
            checks.add(Map.of("label", "_visibility", "ok", true, "issues", List.of()));
        } catch (ApiException ex) {
            missing.add(ex.getMessage() == null ? "可见性配置不合法" : ex.getMessage());
            checks.add(Map.of("label", "_visibility", "ok", false, "issues", List.of(ex.getMessage() == null ? "可见性配置不合法" : ex.getMessage())));
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("contestId", contestId);
        out.put("phase", derivePhase(contest));
        out.put("problemCount", refs.size());
        out.put("releasedCount", released);
        out.put("ready", missing.isEmpty());
        out.put("missing", missing);
        out.put("checks", checks);
        return out;
    }

    public void requireManage(Long userId, boolean canManageAll, String contestId) {
        ContestEntity contest = mustContest(contestId);
        ensureManage(userId, canManageAll, contest);
    }



    private void ensureLabelAvailable(String contestId, String label, Integer ignoreProblemId) {
        List<ContextProblemEntity> rows = contextProblemMapper.selectList(Wrappers.lambdaQuery(ContextProblemEntity.class)
                .eq(ContextProblemEntity::getContextType, "contest")
                .eq(ContextProblemEntity::getContextId, contestId)
                .eq(ContextProblemEntity::getLabel, label));
        boolean duplicated = rows.stream().anyMatch(row -> !Objects.equals(row.getProblemId(), ignoreProblemId));
        if (duplicated) {
            throw new ApiException(ErrorCode.CONFLICT, "题号已被占用");
        }
    }

    /** 活动题克隆（docs/14 §5.3）：题库资产题 → 活动独立题。
     *  visibility/sourceContextType 恒为 contest（课程/练习同机制，靠 contests.origin 区分）。
     *  练习（docs/23）复用此方法：sourceContextId=练习 id。 */
    public ProblemEntity cloneProblemForContest(ProblemEntity source, Long userId, String contestId) {
        ProblemEntity cloned = new ProblemEntity();
        cloned.setTitle(source.getTitle());
        cloned.setType(source.getType());
        cloned.setDifficulty(source.getDifficulty());
        cloned.setKind("context");
        cloned.setOwnerType("admin");
        cloned.setOwnerId(userId);
        cloned.setAssetScope(null);
        cloned.setStatus("draft");
        cloned.setReviewStatus("none");
        cloned.setVisibility("contest");
        cloned.setCreatorId(userId);
        cloned.setOriginProblemId(source.getId());
        cloned.setSourceContextType("contest");
        cloned.setSourceContextId(contestId);
        cloned.setTagIds(source.getTagIds() == null ? List.of() : new ArrayList<>(source.getTagIds()));
        cloned.setKnowledgeTag(source.getKnowledgeTag());
        cloned.setSource(source.getSource());
        cloned.setPracticeMode(source.getPracticeMode());
        cloned.setStatement(source.getStatement());
        cloned.setInputDescription(source.getInputDescription());
        cloned.setOutputDescription(source.getOutputDescription());
        cloned.setSampleInput(source.getSampleInput());
        cloned.setSampleOutput(source.getSampleOutput());
        cloned.setSamples(source.getSamples() == null ? List.of() : new ArrayList<>(source.getSamples()));
        cloned.setConstraints(source.getConstraints());
        cloned.setTimeLimitMs(source.getTimeLimitMs());
        cloned.setMemoryLimitMb(source.getMemoryLimitMb());
        cloned.setTestcaseVersion(source.getTestcaseVersion());
        cloned.setJudgeConfig(source.getJudgeConfig() == null ? new HashMap<>() : new HashMap<>(source.getJudgeConfig()));
        cloned.setHints(source.getHints() == null ? List.of() : new ArrayList<>(source.getHints()));
        cloned.setBlankScore(source.getBlankScore());
        cloned.setTestcaseId(source.getTestcaseId());
        cloned.setSubmissionCount(0);
        cloned.setAcceptedCount(0);
        cloned.setReferenceCount(0);
        cloned.setRejudgeVersion(0);
        return cloned;
    }

    private String nextContestLabel(String contestId) {
        long count = contextProblemMapper.selectCount(Wrappers.lambdaQuery(ContextProblemEntity.class)
                .eq(ContextProblemEntity::getContextType, "contest")
                .eq(ContextProblemEntity::getContextId, contestId));
        int index = (int) count;
        // P1-9: 26 题内 A-Z；超过 Z 回退数字后缀（Z1/Z2...），避免 'A'+26 产出 '[' 非法标签
        if (index < 26) {
            return String.valueOf((char) ('A' + index));
        }
        return "Z" + (index - 25);
    }

    /** 非草稿比赛随时可配题：新增题默认放出，避免半放出状态把新题对学生藏掉。草稿仍等 publish 统一放出。 */
    private boolean defaultReleasedForContest(ContestEntity contest) {
        String lifecycle = contest == null ? null : contest.getLifecycleStatus();
        return lifecycle != null && !"waiting".equals(lifecycle) && !"archived".equals(lifecycle);
    }

    private int defaultWeight(ContestEntity contest) {
        String format = contest.getFormat() == null ? "ACM" : contest.getFormat();
        return "OI".equalsIgnoreCase(format) ? 100 : 0;
    }

    private String newContestId() {
        return "ct-" + UUID.randomUUID().toString().replace("-", "").substring(0, 10);
    }

    private String newContextProblemId() {
        return "cp-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
    }

    private boolean isFinalized(ContestEntity contest) {
        Map<String, Object> competitive = contest.getCompetitiveConfig();
        return competitive != null && bool(competitive.get("finalized"), false);
    }

    private void settleRating(ContestEntity contest) {
        Map<String, Object> competitive = contest.getCompetitiveConfig() == null
                ? new LinkedHashMap<>()
                : new LinkedHashMap<>(contest.getCompetitiveConfig());
        if (bool(competitive.get("ratingSettled"), false)) {
            return;
        }
        // 避免重复结算同一场
        Long existed = ratingRecordMapper.selectCount(Wrappers.lambdaQuery(RatingRecordEntity.class)
                .eq(RatingRecordEntity::getContestId, contest.getId()));
        if (existed != null && existed > 0) {
            competitive.put("ratingSettled", true);
            competitive.put("ratingSettledAt", OffsetDateTime.now().toString());
            contest.setCompetitiveConfig(competitive);
            contestMapper.updateById(contest);
            return;
        }

        StandingView board = contestStandingService.getStandings(null, true, contest.getId(), false);
        List<StandingView.StandingRowView> ranked = board == null || board.getRows() == null
                ? List.of()
                : board.getRows().stream()
                .filter(row -> row != null && row.getUserId() != null && !row.isVirtual())
                .toList();
        List<Long> userIds = ranked.stream().map(row -> {
            try {
                return Long.parseLong(String.valueOf(row.getUserId()));
            } catch (Exception ex) {
                return null;
            }
        }).filter(Objects::nonNull).toList();

        if (userIds.size() >= 2) {
            Map<Long, UserEntity> users = userMapper.selectBatchIds(userIds).stream()
                    .filter(Objects::nonNull)
                    .collect(Collectors.toMap(UserEntity::getId, u -> u, (a, b) -> a));
            Map<Long, Integer> oldRating = new LinkedHashMap<>();
            for (Long id : userIds) {
                UserEntity user = users.get(id);
                oldRating.put(id, user == null || user.getRating() == null ? 1500 : user.getRating());
            }
            Map<Long, Integer> rankByUser = new LinkedHashMap<>();
            for (StandingView.StandingRowView row : ranked) {
                try {
                    Long id = Long.parseLong(String.valueOf(row.getUserId()));
                    rankByUser.put(id, row.getRank() == null ? userIds.size() : row.getRank());
                } catch (Exception ignored) {
                }
            }
            // CF 风格：seed = 1 + Σ P(other beats me)
            // P(other beats me) = 1 / (1 + 10^((myRating - otherRating)/400))
            Map<Long, Double> seed = new LinkedHashMap<>();
            for (Long a : userIds) {
                double sVal = 1.0;
                int ra = oldRating.get(a);
                for (Long b : userIds) {
                    if (Objects.equals(a, b)) continue;
                    int rb = oldRating.get(b);
                    sVal += 1.0 / (1.0 + Math.pow(10.0, (ra - rb) / 400.0));
                }
                seed.put(a, sVal);
            }
            OffsetDateTime now = OffsetDateTime.now();
            for (Long id : userIds) {
                UserEntity user = users.get(id);
                if (user == null) continue;
                double mid = seed.getOrDefault(id, 1.0);
                int place = rankByUser.getOrDefault(id, userIds.size());
                double target = Math.sqrt(Math.max(1.0, mid) * Math.max(1.0, place));
                int lo = 0;
                int hi = 4000;
                while (lo < hi) {
                    int midR = (lo + hi) / 2;
                    // expected rank if current player had rating midR
                    double expected = 1.0;
                    for (Long other : userIds) {
                        if (Objects.equals(id, other)) continue;
                        int rb = oldRating.get(other);
                        expected += 1.0 / (1.0 + Math.pow(10.0, (midR - rb) / 400.0));
                    }
                    // expected 越小越强；若强于 target，继续降 rating
                    if (expected < target) hi = midR;
                    else lo = midR + 1;
                }
                int performance = lo;
                int before = oldRating.get(id);
                // 小样本衰减：人越少变动越小，避免 2 人赛暴涨暴跌
                double weight = Math.min(1.0, Math.max(0.25, (userIds.size() - 1) / 10.0));
                int after = (int) Math.round(before + (performance - before) * weight / 2.0);
                after = Math.max(0, Math.min(4000, after));
                int delta = after - before;

                RatingRecordEntity rec = new RatingRecordEntity();
                rec.setId("rr-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12));
                rec.setUserId(id);
                rec.setContestId(contest.getId());
                rec.setRatingBefore(before);
                rec.setRatingAfter(after);
                rec.setDelta(delta);
                rec.setRankInContest(place);
                rec.setSettledAt(now);
                // P2-10（docs/19）：先幂等插入结算记录、成功后再更新用户 rating——
                // 避免"先副作用后幂等判断"（重复结算路径也会重复 updateById，虽同值无害但顺序不严谨）
                int inserted = ratingRecordMapper.insertIfAbsent(rec);
                if (inserted <= 0) {
                    // 唯一约束(contest_id,user_id)拦截重复结算：跳过，避免重复更新与重复站内信
                    continue;
                }
                user.setRating(after);
                userMapper.updateById(user);

                // best-effort 站内通知：结算结果通知参赛者（P0 修复——原为旧表结构裸 SQL，
                // V6 重建 notifications 表后 body/link_to/read 列不存在、异常被吞导致静默失效；改走 NotificationService）
                // 标题带「系统：」前缀，与系统公告（「系统公告：」）同一套模式——用户从标题即知来源
                try {
                    String title = "系统：Rating " + (delta >= 0 ? "+" + delta : String.valueOf(delta));
                    String body = "比赛「" + (contest.getTitle() == null ? contest.getId() : contest.getTitle())
                            + "」终榜结算：第 " + place + " 名，Rating " + before + " → " + after;
                    notificationService.notify(id, "activity", title, body,
                            "/contests/" + contest.getId(), "contest", contest.getId(), null);
                } catch (Exception ex) {
                    log.warn("rating settle notify failed contestId={} userId={}: {}", contest.getId(), id, ex.getMessage());
                }
            }
        }

        // 参赛人数不足 2 人：不标记 ratingSettled（否则显示"已结算"但 rating 无变化，
        // 且 ratingSettled=true 会永久阻止重试）。标记 skipped + 原因，管理端可见并可重新终榜确认。
        if (userIds.size() < 2) {
            competitive.put("ratingSkipped", true);
            competitive.put("ratingSkippedReason", "参赛人数不足 2 人，未触发 Rating 结算");
        } else {
            competitive.put("ratingSettled", true);
            competitive.put("ratingSettledAt", OffsetDateTime.now().toString());
        }
        contest.setCompetitiveConfig(competitive);
        contestMapper.updateById(contest);
    }

    private Integer allocateProblemId() {
        // P1-9: 原 MAX(id)+1 并发下两个请求算出同一 id → 撞主键 500。
        // 改 DB 序列 nextval（problems_id_seq 存在，GENERATED BY DEFAULT 显式插 id 兼容），并发唯一。
        Integer next = jdbcTemplate.queryForObject(
                "SELECT GREATEST(nextval('problems_id_seq'), 1001)",
                Integer.class);
        return next == null ? 1001 : next;
    }


    

    private List<ContestEntity> filterVisibleContests(List<ContestEntity> entities, Long userId, boolean canManageAll) {
        if (canManageAll || entities == null || entities.isEmpty()) return entities;
        List<ContestEntity> out = new ArrayList<>();
        for (ContestEntity contest : entities) {
            if (contest == null) continue;
            if (userId != null && Objects.equals(contest.getCreatorId(), userId)) {
                out.add(contest);
                continue;
            }
            if ("private".equals(contest.getVisibility())) {
                continue;
            }
            out.add(contest);
        }
        return out;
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

    private String normalizeFormat(String raw) {
        String value = raw == null ? "ACM" : raw.trim().toUpperCase(Locale.ROOT);
        if ("IOI".equals(value)) value = "OI";
        if (!FORMATS.contains(value)) throw new ApiException(ErrorCode.VALIDATION_FAILED, "比赛赛制不合法");
        return value;
    }

    private String normalizeVisibility(String raw) {
        String value = raw == null ? "private" : raw.trim().toLowerCase(Locale.ROOT);
        if (!VISIBILITIES.contains(value)) throw new ApiException(ErrorCode.VALIDATION_FAILED, "比赛可见性不合法");
        return value;
    }

    private String normalizeLabel(String raw) {
        String value = raw == null ? "" : raw.trim().toUpperCase(Locale.ROOT);
        if (value.isBlank()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "题号不能为空");
        return value;
    }

    private String normalizeProblemType(String raw) {
        String value = raw == null ? "program" : raw.trim().toLowerCase(Locale.ROOT);
        if (!Set.of("program", "function", "blank").contains(value)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "题目类型不合法");
        }
        return value;
    }

    private String normalizeDifficulty(String raw) {
        String value = raw == null ? "mid" : raw.trim().toLowerCase(Locale.ROOT);
        if (!Set.of("easy", "mid", "hard").contains(value)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "题目难度不合法");
        }
        return value;
    }

    private void validateContestWindow(OffsetDateTime startAt, OffsetDateTime endAt) {
        if (startAt == null || endAt == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "开始时间和结束时间不能为空");
        }
        if (!endAt.isAfter(startAt)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "结束时间必须晚于开始时间");
        }
    }

    private void validateVisibility(ContestEntity contest) {
        if ("password".equals(contest.getVisibility()) && blank(contest.getPassword())) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "口令赛必须设置访问口令");
        }
    }

    private void applyEditableFields(ContestEntity contest, Map<String, Object> payload, boolean creating) {
        contest.setSlug(str(payload, "slug", contest.getSlug()));
        contest.setTitle(str(payload, "title", creating ? "新建比赛" : contest.getTitle()));
        contest.setDescription(str(payload, "description", creating ? "" : contest.getDescription()));
        contest.setTagline(str(payload, "tagline", contest.getTagline()));
        if (payload.containsKey("difficultyHint") && payload.get("difficultyHint") instanceof Map<?, ?> m) {
            contest.setDifficultyLevel(intOrNull(m.get("level")));
            contest.setDifficultyText(m.get("text") == null ? null : String.valueOf(m.get("text")));
        }
        String requestedFormat = normalizeFormat(str(payload, "format", creating ? "ACM" : contest.getFormat()));
        if (!creating && contest.getFormat() != null && !requestedFormat.equalsIgnoreCase(contest.getFormat())) {
            throw new ApiException(ErrorCode.CONFLICT, "比赛创建后赛制不可修改");
        }
        contest.setFormat(requestedFormat);
        contest.setVisibility(normalizeVisibility(str(payload, "visibility", creating ? "private" : contest.getVisibility())));
        if (creating && payload.containsKey("origin")) {
            String origin = str(payload, "origin", null);
            contest.setOrigin(origin == null || origin.isBlank() ? null : origin.trim());
        }
        if (payload.containsKey("password")) {
            String rawPassword = str(payload, "password", "");
            if ("password".equals(contest.getVisibility())) {
                if (rawPassword != null && !rawPassword.isBlank()) {
                    String trimmed = rawPassword.trim();
                    String existing = contest.getPassword();
                    // 未改口令时前端可能回传空；历史哈希不会回显。若误回传旧哈希则保持不变。
                    if (existing != null && existing.equals(trimmed)) {
                        // no-op
                    } else if (trimmed.startsWith("$") || trimmed.startsWith("{")) {
                        // ignore encoded-looking payload; keep existing
                    } else {
                        // 比赛口令按共享访问码明文存储，便于管理端回显
                        contest.setPassword(trimmed);
                    }
                } else if (creating || contest.getPassword() == null || contest.getPassword().isBlank()) {
                    contest.setPassword(null);
                }
            } else {
                contest.setPassword(null);
            }
        } else if (creating && !"password".equals(contest.getVisibility())) {
            contest.setPassword(null);
        }
        OffsetDateTime defaultStart = creating
                ? OffsetDateTime.now().plusDays(1).truncatedTo(ChronoUnit.HOURS)
                : contest.getStartAt();
        contest.setStartAt(parseTime(payload.get("startAt"), defaultStart));
        OffsetDateTime defaultEnd = creating
                ? (contest.getStartAt() == null ? defaultStart : contest.getStartAt()).plusHours(3)
                : contest.getEndAt();
        contest.setEndAt(parseTime(payload.get("endAt"), defaultEnd));
        // v2 移除 requireRegistration/registrationOpenAt/allowLateJoin (DB 列已 drop)
        contest.setAllowVirtual(bool(payload, "allowVirtual", true));
        contest.setRated(bool(payload, "rated", false));

        if (payload.get("competitive") instanceof Map<?, ?> competitive) {
            Map<String, Object> cfg = copyMap(competitive);
            // active 只能由封榜/解封接口修改；通用配置保存不得制造无 freeze_at 的封榜状态。
            if (cfg.get("freeze") instanceof Map<?, ?> freezeRaw) {
                Map<String, Object> freeze = new LinkedHashMap<>();
                for (Map.Entry<?, ?> e : freezeRaw.entrySet()) {
                    if (e.getKey() != null) freeze.put(String.valueOf(e.getKey()), e.getValue());
                }
                freeze.putIfAbsent("enabled", false);
                freeze.putIfAbsent("freezeMinutes", 60);
                freeze.putIfAbsent("hideOwnResult", false);
                freeze.putIfAbsent("autoTriggeredAt", null);
                Map<String, Object> previousFreeze = ContestAccess.freezeConfig(contest);
                boolean wasAutoEnabled = Boolean.TRUE.equals(previousFreeze.get("enabled"))
                        || "true".equalsIgnoreCase(String.valueOf(previousFreeze.get("enabled")));
                boolean autoEnabled = Boolean.TRUE.equals(freeze.get("enabled"))
                        || "true".equalsIgnoreCase(String.valueOf(freeze.get("enabled")));
                // 管理员重新开启自动封榜，即重新安排下一次一次性触发。
                if (autoEnabled && !wasAutoEnabled) {
                    if (contest.getEndAt() == null || !OffsetDateTime.now().isBefore(contest.getEndAt())) {
                        throw new ApiException(ErrorCode.VALIDATION_FAILED, "比赛已结束，不能启用赛末自动封榜");
                    }
                    if (intOrDefault(freeze.get("freezeMinutes"), 60) <= 0) {
                        throw new ApiException(ErrorCode.VALIDATION_FAILED, "自动封榜时长必须为正整数");
                    }
                    freeze.put("autoTriggeredAt", null);
                }
                // active 默认只能由封榜/解封接口修改；唯一例外是"创建即封榜"：
                // 创建时尊重 payload 的 freeze.active（配合 create() 内 markFrozen 持久化 freeze_at，
                // 避免制造无 freeze_at 的封榜状态）；编辑态仍强制保留运行时状态。
                boolean persistedFreezeActive = creating
                        ? Boolean.TRUE.equals(freeze.get("active"))
                        : ContestAccess.freezeActive(contest);
                freeze.put("active", persistedFreezeActive);
                cfg.put("freeze", freeze);
                contest.setCompetitiveConfig(ContestCompetitiveConfig.normalize(cfg));
                contest.setFrozen(persistedFreezeActive);
            } else {
                contest.setCompetitiveConfig(ContestCompetitiveConfig.normalize(cfg));
            }
        } else if (creating || contest.getCompetitiveConfig() == null) {
            contest.setCompetitiveConfig(defaultCompetitiveConfig());
        }
        if (payload.containsKey("examMode")) {
            boolean requestedExamMode = Boolean.parseBoolean(String.valueOf(payload.get("examMode")));
            boolean currentExamMode = Boolean.TRUE.equals(contest.getExamMode());
            if (!creating && requestedExamMode != currentExamMode && !"waiting".equals(ContestAccess.derivePhase(contest))) {
                throw new ApiException(ErrorCode.CONFLICT, "考试模式仅可在比赛开始前调整");
            }
            if (requestedExamMode && (Boolean.TRUE.equals(contest.getAllowVirtual()) || Boolean.TRUE.equals(contest.getRated()))) {
                throw new ApiException(ErrorCode.VALIDATION_FAILED, "考试模式不支持虚拟参赛或 Rating，请先关闭相关配置");
            }
            // 开关互斥（API 层兜底，与前端 applyExamMode 一致）：考试模式强制关闭答疑区/讨论区/赛后互看代码
            if (requestedExamMode) {
                Map<String, Object> cfg = contest.getCompetitiveConfig() == null
                        ? new LinkedHashMap<>()
                        : new LinkedHashMap<>(contest.getCompetitiveConfig());
                Map<String, Object> interaction = new LinkedHashMap<>();
                if (cfg.get("interaction") instanceof Map<?, ?> rawInteraction) {
                    for (Map.Entry<?, ?> e : rawInteraction.entrySet()) {
                        if (e.getKey() != null) interaction.put(String.valueOf(e.getKey()), e.getValue());
                    }
                }
                interaction.put("clarificationEnabled", false);
                interaction.put("problemDiscussionEnabled", false);
                interaction.put("showOthersCodeAfterEnd", false);
                cfg.put("interaction", interaction);
                contest.setCompetitiveConfig(ContestCompetitiveConfig.normalize(cfg));
            }
            contest.setExamMode(requestedExamMode);
        } else if (creating || contest.getExamMode() == null) {
            contest.setExamMode(false);
        }
        // 取消私有邀请：清理历史 competitive_config.invitedUserIds
        if (contest.getCompetitiveConfig() != null && contest.getCompetitiveConfig().containsKey("invitedUserIds")) {
            Map<String, Object> competitiveCfg = new LinkedHashMap<>(contest.getCompetitiveConfig());
            competitiveCfg.remove("invitedUserIds");
            contest.setCompetitiveConfig(competitiveCfg);
        }
    }

    private Map<String, Object> defaultCompetitiveConfig() {
        Map<String, Object> freeze = new LinkedHashMap<>();
        freeze.put("enabled", false);
        freeze.put("freezeMinutes", 60);
        freeze.put("hideOwnResult", false);
        freeze.put("active", false);
        freeze.put("autoTriggeredAt", null);

        Map<String, Object> config = new LinkedHashMap<>();
        config.put("penaltyMinutes", 20);
        config.put("ceCountsPenalty", false);
        config.put("oiScoring", "best_total");
        config.put("judgeReportMode", "realtime");
        config.put("freeze", freeze);
        Map<String, Object> interaction = new LinkedHashMap<>();
        interaction.put("clarificationEnabled", true);
        interaction.put("problemDiscussionEnabled", false);
        interaction.put("showOthersCodeAfterEnd", false);
        config.put("interaction", interaction);
        return config;
    }

    private Map<String, Object> copyMap(Map<?, ?> raw) {
        Map<String, Object> map = new LinkedHashMap<>();
        for (Map.Entry<?, ?> entry : raw.entrySet()) {
            if (entry.getKey() == null) continue;
            map.put(String.valueOf(entry.getKey()), entry.getValue());
        }
        return map;
    }

    private OffsetDateTime parseTime(Object raw, OffsetDateTime def) {
        if (raw == null) return def;
        String value = String.valueOf(raw).trim();
        if (value.isEmpty()) return null;
        try {
            return OffsetDateTime.parse(value);
        } catch (Exception ex) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "时间格式不合法");
        }
    }

    private String str(Map<String, Object> map, String key, String def) {
        Object raw = map.get(key);
        if (raw == null) return def;
        String value = String.valueOf(raw);
        return "null".equalsIgnoreCase(value) ? null : value;
    }

    private boolean bool(Map<String, Object> map, String key, boolean def) {
        Object raw = map.get(key);
        return bool(raw, def);
    }

    private boolean bool(Object raw, boolean def) {
        if (raw == null) return def;
        if (raw instanceof Boolean b) return b;
        return Boolean.parseBoolean(String.valueOf(raw));
    }

    private Integer intOrNull(Object raw) {
        if (raw == null) return null;
        try {
            return Integer.parseInt(String.valueOf(raw));
        } catch (NumberFormatException ex) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "数值字段格式不正确");
        }
    }

    private int intOrDefault(Object raw, int def) {
        Integer parsed = intOrNull(raw);
        return parsed == null ? def : parsed;
    }

    private boolean blank(String value) {
        return value == null || value.isBlank();
    }

    private String contestPracticeMode(ContestEntity contest) {
        String format = contest.getFormat() == null ? "ACM" : contest.getFormat();
        return "OI".equalsIgnoreCase(format) ? "oi" : "acm";
    }

    private void ensurePracticeModeMatchesContest(ContestEntity contest, ProblemEntity problem) {
        if (problem == null) return;
        if ("course".equals(contest.getOrigin())) return; // 课程作业/考试允许导入任意赛制题目（docs/16）
        String expected = contestPracticeMode(contest);
        String actual = problem.getPracticeMode() == null ? "acm" : problem.getPracticeMode().trim().toLowerCase(Locale.ROOT);
        if ("ioi".equals(actual)) actual = "oi";
        if (!expected.equals(actual)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED,
                    "当前比赛是 " + contest.getFormat() + " 制，只能导入同赛制题目");
        }
    }

}
