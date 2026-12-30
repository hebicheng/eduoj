package com.eduoj.course.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.common.security.Capability;
import com.eduoj.contest.dto.StandingView;
import com.eduoj.contest.engine.ActivityEngineFacade;
import com.eduoj.contest.engine.StandingCsv;
import com.eduoj.course.dto.AssignmentView;
import com.eduoj.course.dto.CourseStatsView;
import com.eduoj.course.entity.AssignmentEntity;
import com.eduoj.course.entity.CourseEntity;
import com.eduoj.course.entity.CourseMemberEntity;
import com.eduoj.course.mapper.AssignmentMapper;
import com.eduoj.course.mapper.CourseMapper;
import com.eduoj.course.mapper.CourseMemberMapper;
import com.eduoj.user.entity.UserEntity;
import com.eduoj.user.mapper.UserMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * 作业/考试（docs/16 规则）：成员公开、外部不可见（非成员 404）；
 * 活动载体复用比赛引擎（ActivityEngineFacade）；作业不计 Rating。
 */
@Service
@RequiredArgsConstructor
public class AssignmentService {

    private static final Set<String> TYPES = Set.of("homework", "exam");

    private final AssignmentMapper assignmentMapper;
    private final CourseMapper courseMapper;
    private final CourseMemberMapper memberMapper;
    private final UserMapper userMapper;
    private final ActivityEngineFacade activityEngine;
    private final com.eduoj.infra.notification.service.NotificationService notificationService;

    // ── 权限 ──

    private CourseEntity requireCourse(Long courseId) {
        CourseEntity c = courseMapper.selectById(courseId);
        if (c == null) throw new ApiException(ErrorCode.NOT_FOUND, "课程不存在");
        return c;
    }

    /** 课程学生成员 id（不含教师） */
    private List<Long> courseStudentIds(Long courseId) {
        return memberMapper.selectList(new LambdaQueryWrapper<CourseMemberEntity>()
                        .eq(CourseMemberEntity::getCourseId, courseId)
                        .eq(CourseMemberEntity::getRole, "student"))
                .stream().map(CourseMemberEntity::getUserId).distinct().toList();
    }

    /** 课程管理权限：manage.all（超管）或课程 owner/teacher */
    private void requireCourseManage(AuthPrincipal me, CourseEntity course) {
        if (me == null) throw ApiException.unauthorized();
        if (me.can(Capability.COURSE_MANAGE_ALL)) return;
        CourseMemberEntity m = memberMapper.selectOne(Wrappers.lambdaQuery(CourseMemberEntity.class)
                .eq(CourseMemberEntity::getCourseId, course.getId())
                .eq(CourseMemberEntity::getUserId, me.userId()));
        if (m == null || (!m.getRole().equals("owner") && !m.getRole().equals("teacher"))) {
            throw new ApiException(ErrorCode.FORBIDDEN, "无权管理该课程");
        }
    }

    /** 成员校验：非成员一律 404（不可见语义）；超管（manage.all）豁免——可读任意课程作业/考试 */
    private void requireMember(AuthPrincipal me, Long courseId) {
        if (me == null) throw ApiException.unauthorized();
        if (me.can(Capability.COURSE_MANAGE_ALL)) return;
        CourseMemberEntity m = memberMapper.selectOne(Wrappers.lambdaQuery(CourseMemberEntity.class)
                .eq(CourseMemberEntity::getCourseId, courseId)
                .eq(CourseMemberEntity::getUserId, me.userId()));
        if (m == null) throw new ApiException(ErrorCode.NOT_FOUND, "课程不存在");
    }

    /** 成员或 manage.all（超管看全站课程统计） */
    private void requireMemberOrManager(AuthPrincipal me, Long courseId) {
        if (me == null) throw ApiException.unauthorized();
        if (me.can(Capability.COURSE_MANAGE_ALL)) return;
        requireMember(me, courseId);
    }

    /** 是否课程管理身份（owner/teacher 或 manage.all） */
    private boolean isCourseManager(AuthPrincipal me, Long courseId) {
        if (me == null) return false;
        if (me.can(Capability.COURSE_MANAGE_ALL)) return true;
        CourseMemberEntity m = memberMapper.selectOne(Wrappers.lambdaQuery(CourseMemberEntity.class)
                .eq(CourseMemberEntity::getCourseId, courseId)
                .eq(CourseMemberEntity::getUserId, me.userId()));
        return m != null && (m.getRole().equals("owner") || m.getRole().equals("teacher"));
    }

    private AssignmentEntity requireAssignment(Long id) {
        AssignmentEntity a = assignmentMapper.selectById(id);
        if (a == null) throw new ApiException(ErrorCode.NOT_FOUND, "作业不存在");
        return a;
    }

    private static boolean studentVisible(AssignmentEntity a) {
        return !Boolean.TRUE.equals(a.getHidden()) && ("published".equals(a.getStatus())
                || "closed".equals(a.getStatus()) || "graded".equals(a.getStatus()));
    }

    private void requireStudentView(AssignmentEntity a) {
        if (!studentVisible(a) || "archived".equals(requireCourse(a.getCourseId()).getStatus())) {
            throw ApiException.notFound("作业不存在");
        }
    }

    private AssignmentEntity forChange(AuthPrincipal me, Long id) {
        AssignmentEntity assignment = assignmentMapper.selectOne(Wrappers.lambdaQuery(AssignmentEntity.class)
                .eq(AssignmentEntity::getId, id).last("FOR UPDATE"));
        if (assignment == null) throw ApiException.notFound("作业不存在");
        CourseEntity course = requireCourse(assignment.getCourseId());
        requireCourseManage(me, course);
        if ("archived".equals(course.getStatus()) || "archived".equals(assignment.getStatus())) {
            throw ApiException.conflict("课程或任务已归档");
        }
        if (assignment.getActivityId() == null || assignment.getActivityId().isBlank()) {
            throw ApiException.conflict("任务未关联课程活动");
        }
        return assignment;
    }

    private static Integer submissionLimit(Object raw) {
        if (raw == null || raw.toString().isBlank()) return null;
        try {
            int value = Integer.parseInt(raw.toString());
            if (value > 0) return value;
        } catch (NumberFormatException ignored) { }
        throw new ApiException(ErrorCode.VALIDATION_FAILED, "提交次数上限必须为正整数");
    }

    private static void checkWindow(OffsetDateTime start, OffsetDateTime end) {
        if (start != null && end != null && !start.isBefore(end)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "截止时间应晚于开始时间");
        }
    }

    // 任务允许留空，比赛表的两端均非空。未配置完整的考试仅保存为草稿。
    private record ActivityWindow(OffsetDateTime start, OffsetDateTime end) {}

    private static ActivityWindow activityWindow(boolean exam, boolean draft, OffsetDateTime start,
                                                 OffsetDateTime end, OffsetDateTime createdAt) {
        checkWindow(start, end);
        if (exam && (start == null || end == null)) {
            if (draft) return new ActivityWindow(null, null);
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "请设置考试开始时间和截止时间");
        }
        // 作业默认创建即开放。无限期只在比赛表中使用远期截止值，任务仍保留 null。
        if (end == null) end = OffsetDateTime.parse("9999-12-31T23:59:59Z");
        if (start == null) {
            start = createdAt == null ? OffsetDateTime.now() : createdAt;
            if (!start.isBefore(end)) start = end.minusSeconds(1);
        }
        checkWindow(start, end);
        return new ActivityWindow(start, end);
    }

    private void syncWindow(long operatorId, AssignmentEntity a, boolean draft) {
        var window = activityWindow("exam".equals(a.getType()), draft, a.getStartsAt(), a.getEndsAt(), a.getCreatedAt());
        if (window.start() != null) {
            activityEngine.updateActivityWindow(operatorId, a.getActivityId(), window.start(), window.end());
        }
    }

    private AssignmentView toView(AssignmentEntity a, long operatorId) {
        long problemCount = 0;
        Map<String, Object> freeze = Map.of();
        if (a.getActivityId() != null) {
            try {
                problemCount = activityEngine.listProblems(operatorId, a.getActivityId()).size();
            } catch (Exception ignored) {
                // 活动未就绪时题数为 0
            }
            try {
                freeze = freezeOf(activityEngine.competitiveConfig(operatorId, a.getActivityId()));
            } catch (Exception ignored) {
                // 活动未就绪时封榜配置为空
            }
        }
        return new AssignmentView(String.valueOf(a.getId()), String.valueOf(a.getCourseId()),
                a.getType(), a.getTitle(), a.getDescription(), a.getStatus(),
                Boolean.TRUE.equals(a.getHidden()),
                a.getStartsAt() == null ? null : a.getStartsAt().toString(),
                a.getEndsAt() == null ? null : a.getEndsAt().toString(),
                a.getActivityId(), (int) problemCount,
                a.getAllowLate() == null ? Boolean.TRUE : a.getAllowLate(), a.getMaxSubmissions(),
                freezeActive(freeze), freezeHideOwnResult(freeze));
    }

    /** 从 payload/competitive 中提取 freeze 子配置（无则空 map） */
    private static Map<String, Object> freezeOf(Map<String, Object> payload) {
        Object raw = payload.get("freeze");
        if (raw instanceof Map<?, ?> m) {
            Map<String, Object> f = new LinkedHashMap<>();
            for (Map.Entry<?, ?> e : m.entrySet()) {
                if (e.getKey() != null) f.put(String.valueOf(e.getKey()), e.getValue());
            }
            return f;
        }
        return Map.of();
    }

    /** 当前是否已封榜（freeze.active） */
    private static boolean freezeActive(Map<String, Object> freeze) {
        return "true".equalsIgnoreCase(String.valueOf(freeze.get("active")));
    }

    private static boolean freezeHideOwnResult(Map<String, Object> freeze) {
        return "true".equalsIgnoreCase(String.valueOf(freeze.get("hideOwnResult")));
    }

    // ── 查询 ──

    /** 课程作业/考试列表（成员可见；非成员 404）。草稿与隐藏项仅管理端可见，学生看不到 */
    public List<AssignmentView> list(AuthPrincipal me, Long courseId) {
        requireCourse(courseId);
        requireMember(me, courseId);
        boolean manager = isCourseManager(me, courseId);
        List<AssignmentEntity> rows = assignmentMapper.selectList(new LambdaQueryWrapper<AssignmentEntity>()
                .eq(AssignmentEntity::getCourseId, courseId)
                .orderByDesc(AssignmentEntity::getCreatedAt));
        return rows.stream()
                .filter(a -> manager || studentVisible(a))
                .map(a -> toView(a, me.userId())).toList();
    }

    /** 课程作业/考试列表（服务端分页，管理端课程编辑页用）。type=all|homework|exam；
     * 可见性过滤下推 SQL（非管理端不返回 draft/hidden），避免 LIMIT 后内存过滤导致分页条数不准；
     * counts 提供 all/homework/exam 三个 tab 计数，不受当前 type 筛选影响。 */
    public AssignmentPageResult listPage(AuthPrincipal me, Long courseId, String type, Integer pageNo, Integer pageSize) {
        requireCourse(courseId);
        requireMember(me, courseId);
        boolean manager = isCourseManager(me, courseId);
        java.util.function.Consumer<LambdaQueryWrapper<AssignmentEntity>> visibility = (q) -> {
            if (!manager) q.in(AssignmentEntity::getStatus, "published", "closed", "graded").eq(AssignmentEntity::getHidden, false);
        };
        // 各类型计数（tab 徽标），不受当前 type 筛选影响
        Long all = assignmentMapper.selectCount(baseQuery(courseId, visibility));
        Long homework = assignmentMapper.selectCount(baseQuery(courseId, visibility).eq(AssignmentEntity::getType, "homework"));
        Long exam = assignmentMapper.selectCount(baseQuery(courseId, visibility).eq(AssignmentEntity::getType, "exam"));
        // 当前页数据（按 type 筛选）
        LambdaQueryWrapper<AssignmentEntity> query = baseQuery(courseId, visibility);
        if (type != null && !"all".equals(type)) query.eq(AssignmentEntity::getType, type);
        Long total = assignmentMapper.selectCount(query);
        // 排序在 count 之后追加（PG 的 COUNT 不允许带 ORDER BY）
        query.orderByDesc(AssignmentEntity::getCreatedAt);
        int page = pageNo == null || pageNo < 1 ? 1 : pageNo;
        int size = pageSize == null || pageSize < 1 ? 20 : Math.min(pageSize, 200);
        query.last("LIMIT " + size + " OFFSET " + Math.max(0, (page - 1) * size));
        List<AssignmentView> items = assignmentMapper.selectList(query).stream()
                .map(a -> toView(a, me.userId())).toList();
        long totalCount = total == null ? 0L : total;
        Map<String, Long> counts = new HashMap<>();
        counts.put("all", all == null ? 0L : all);
        counts.put("homework", homework == null ? 0L : homework);
        counts.put("exam", exam == null ? 0L : exam);
        return new AssignmentPageResult(items, totalCount, page, size, counts);
    }

    /** 带可见性过滤的基础查询（每次调用返回新实例，避免复用 wrapper 互相污染） */
    private LambdaQueryWrapper<AssignmentEntity> baseQuery(Long courseId, java.util.function.Consumer<LambdaQueryWrapper<AssignmentEntity>> visibility) {
        LambdaQueryWrapper<AssignmentEntity> q = new LambdaQueryWrapper<AssignmentEntity>()
                .eq(AssignmentEntity::getCourseId, courseId);
        visibility.accept(q);
        return q;
    }

    /** 课程作业/考试分页结果（与比赛/课程列表接口一致：items/total/counts） */
    public record AssignmentPageResult(List<AssignmentView> items, long total, int pageNo, int pageSize, Map<String, Long> counts) {
    }

    public AssignmentView get(AuthPrincipal me, Long id) {
        AssignmentEntity a = requireAssignment(id);
        requireMember(me, a.getCourseId());
        CourseEntity course = requireCourse(a.getCourseId());
        boolean manager = isCourseManager(me, a.getCourseId());
        // 学生视角草稿/隐藏作业不可见（404 语义）；归档课程的作业/考试学生端不可进入
        //（归档语义=只读可见：学生只能看课程信息/公告，作业考试停止开放）
        if (!manager && (!studentVisible(a)
                || "archived".equals(course.getStatus()))) {
            throw new ApiException(ErrorCode.NOT_FOUND, "作业不存在");
        }
        return toView(a, me.userId());
    }

    // ── 写操作 ──

    /** 创建作业/考试：建私有活动（比赛引擎）并落 assignment */
    @Transactional
    public AssignmentView create(AuthPrincipal me, Long courseId, Map<String, Object> payload) {
        CourseEntity course = requireCourse(courseId);
        requireCourseManage(me, course);
        String type = payload.get("type") == null ? "homework" : String.valueOf(payload.get("type"));
        if (!TYPES.contains(type)) throw new ApiException(ErrorCode.VALIDATION_FAILED, "类型不合法");
        String title = payload.get("title") == null ? null : String.valueOf(payload.get("title"));
        if (title == null || title.isBlank()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "标题不能为空");
        if ("archived".equals(course.getStatus())) throw ApiException.conflict("课程已归档");
        boolean examMode = "exam".equals(type);
        // 时间 key 统一：前端发 endsAt，兼容旧 endAt
        OffsetDateTime startsAt = parseTime(payload.get("startsAt"));
        Object rawEnd = payload.containsKey("endsAt") ? payload.get("endsAt") : payload.get("endAt");
        OffsetDateTime endsAt = parseTime(rawEnd);
        OffsetDateTime createdAt = OffsetDateTime.now();
        var window = activityWindow(examMode, true, startsAt, endsAt, createdAt);
        // 考试为定时制，不允许逾期提交（allowLate 恒 false）；作业默认允许补交
        boolean allowLate = examMode ? false
                : payload.get("allowLate") == null ? Boolean.TRUE : Boolean.parseBoolean(String.valueOf(payload.get("allowLate")));

        String activityId = activityEngine.createActivity(me.userId(),
                new ActivityEngineFacade.ActivitySpec(
                        title,
                        payload.get("description") == null ? null : String.valueOf(payload.get("description")),
                        examMode,
                        window.start(),
                        window.end(),
                        freezeHideOwnResult(freezeOf(payload))));

        AssignmentEntity a = new AssignmentEntity();
        a.setCourseId(courseId);
        a.setType(type);
        a.setTitle(title.trim());
        a.setDescription(payload.get("description") == null ? null : String.valueOf(payload.get("description")));
        a.setStatus("draft");
        a.setHidden(Boolean.TRUE.equals(payload.get("hidden")));
        a.setStartsAt(startsAt);
        a.setEndsAt(endsAt);
        a.setActivityId(activityId);
        a.setAllowLate(allowLate);
        Object maxSub = payload.get("maxSubmissions");
        a.setMaxSubmissions(submissionLimit(maxSub));
        a.setCreatedBy(me.userId());
        a.setCreatedAt(createdAt);
        assignmentMapper.insert(a);
        // 创建即封榜（闭卷考试）：复用活动封榜链路（setFreezeActive + markFrozen + audit，freezeAt=now）。
        // 考试期间学生提交只显示"已提交/待出结果"；发布成绩 grade() 自动解封恢复完整判定。
        Map<String, Object> freeze = freezeOf(payload);
        if (examMode && freezeActive(freeze)) {
            activityEngine.freeze(me.userId(), activityId, freezeHideOwnResult(freeze), null);
        }
        return toView(a, me.userId());
    }

    @Transactional
    public AssignmentView update(AuthPrincipal me, Long id, Map<String, Object> payload) {
        AssignmentEntity a = forChange(me, id);
        if (payload.containsKey("title") && payload.get("title") != null) {
            String t = String.valueOf(payload.get("title")).trim();
            if (t.isBlank()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "标题不能为空");
            a.setTitle(t);
        }
        if (payload.containsKey("description")) {
            Object v = payload.get("description");
            a.setDescription(v == null ? null : String.valueOf(v));
        }
        OffsetDateTime previousEnd = a.getEndsAt();
        boolean changeStart = payload.containsKey("startsAt");
        boolean changeEnd = payload.containsKey("endsAt") || payload.containsKey("endAt");
        if (changeStart || changeEnd) {
            if (changeStart) a.setStartsAt(parseTime(payload.get("startsAt")));
            Object rawEnd = payload.containsKey("endsAt") ? payload.get("endsAt") : payload.get("endAt");
            if (changeEnd) a.setEndsAt(parseTime(rawEnd));
            syncWindow(me.userId(), a, "draft".equals(a.getStatus()));
        }
        if (payload.containsKey("allowLate")) {
            boolean allow = Boolean.parseBoolean(String.valueOf(payload.get("allowLate")));
            // 考试定时制恒不允许补交
            a.setAllowLate("exam".equals(a.getType()) ? false : allow);
        }
        if (payload.containsKey("maxSubmissions")) {
            Object maxSub = payload.get("maxSubmissions");
            a.setMaxSubmissions(submissionLimit(maxSub));
        }
        if (payload.containsKey("hidden")) {
            // 对学生隐藏（已发布但对学生端不可见；管理端仍可见）
            a.setHidden(Boolean.parseBoolean(String.valueOf(payload.get("hidden"))));
        }
        if ("exam".equals(a.getType()) && freezeOf(payload).containsKey("hideOwnResult")) {
            activityEngine.updateCompetitiveConfig(me.userId(), a.getActivityId(),
                    Map.of("freeze", Map.of("hideOwnResult", freezeHideOwnResult(freezeOf(payload)))));
        }
        boolean resetReminder = a.getRemindSentAt() != null && changeEnd && (previousEnd == null
                || a.getEndsAt() == null || !previousEnd.isEqual(a.getEndsAt()));
        if (resetReminder) a.setRemindSentAt(null);
        var changes = new com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper<AssignmentEntity>()
                .eq(AssignmentEntity::getId, id)
                .set(resetReminder, AssignmentEntity::getRemindSentAt, null)
                .set(changeStart && a.getStartsAt() == null, AssignmentEntity::getStartsAt, null)
                .set(changeEnd && a.getEndsAt() == null, AssignmentEntity::getEndsAt, null)
                .set(payload.containsKey("maxSubmissions") && a.getMaxSubmissions() == null, AssignmentEntity::getMaxSubmissions, null)
                .set(payload.containsKey("description") && a.getDescription() == null, AssignmentEntity::getDescription, null);
        assignmentMapper.update(a, changes);
        return toView(a, me.userId());
    }

    /** 手动封榜（仅考试；hideOwnResult 封榜强度、freezeAt 截断时间可选，行为与比赛封榜一致） */
    @Transactional
    public AssignmentView freeze(AuthPrincipal me, Long id, Map<String, Object> payload) {
        AssignmentEntity a = forChange(me, id);
        if ("graded".equals(a.getStatus())) throw ApiException.conflict("成绩已发布，不能再封榜");
        if (!"exam".equals(a.getType())) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "仅考试支持封榜");
        }
        Boolean hideOwnResult = payload.get("hideOwnResult") == null
                ? null : Boolean.parseBoolean(String.valueOf(payload.get("hideOwnResult")));
        String freezeAt = payload.get("freezeAt") == null ? null : String.valueOf(payload.get("freezeAt"));
        activityEngine.freeze(me.userId(), a.getActivityId(), hideOwnResult, freezeAt);
        return toView(a, me.userId());
    }

    /** 手动解封 */
    @Transactional
    public AssignmentView unfreeze(AuthPrincipal me, Long id) {
        AssignmentEntity a = forChange(me, id);
        if (!"exam".equals(a.getType())) throw ApiException.conflict("仅考试支持解封");
        activityEngine.unfreeze(me.userId(), a.getActivityId());
        return toView(a, me.userId());
    }

    @Transactional
    public AssignmentView publish(AuthPrincipal me, Long id) {
        AssignmentEntity a = forChange(me, id);
        if (!"draft".equals(a.getStatus())) throw ApiException.conflict("仅草稿可以发布");
        syncWindow(me.userId(), a, false);
        activityEngine.publish(me.userId(), a.getActivityId());
        a.setStatus("published");
        assignmentMapper.updateById(a);
        // 通知课程学生：作业/考试已发布
        String typeLabel = "exam".equals(a.getType()) ? "考试" : "作业";
        if (!Boolean.TRUE.equals(a.getHidden())) notificationService.notifyMany(courseStudentIds(a.getCourseId()), "activity",
                typeLabel + "「" + a.getTitle() + "」已发布",
                null, "/course/" + a.getCourseId(), "assignment", String.valueOf(a.getId()), me.userId());
        return toView(a, me.userId());
    }

    @Transactional
    public AssignmentView close(AuthPrincipal me, Long id) {
        AssignmentEntity a = forChange(me, id);
        if (!"published".equals(a.getStatus())) throw ApiException.conflict("仅已发布的任务可以关闭");
        a.setStatus("closed");
        assignmentMapper.updateById(a);
        return toView(a, me.userId());
    }

    @Transactional
    public AssignmentView archive(AuthPrincipal me, Long id) {
        AssignmentEntity a = forChange(me, id);
        activityEngine.archive(me.userId(), a.getActivityId());
        a.setStatus("archived");
        assignmentMapper.updateById(a);
        return toView(a, me.userId());
    }

    /** 发布成绩（教师/超管）：状态置 graded，学生端成绩单随之可见。考试须结束后才能发布 */
    @Transactional
    public AssignmentView grade(AuthPrincipal me, Long id) {
        AssignmentEntity a = forChange(me, id);
        if (!Set.of("published", "closed", "graded").contains(a.getStatus())) throw ApiException.conflict("任务尚未发布");
        if ("exam".equals(a.getType()) && (a.getEndsAt() == null || OffsetDateTime.now().isBefore(a.getEndsAt()))) {
            throw new ApiException(ErrorCode.CONFLICT, "考试尚未结束，不能发布成绩");
        }
        activityEngine.prepareGrades(me.userId(), a.getActivityId());
        if (freezeActive(freezeOf(activityEngine.competitiveConfig(me.userId(), a.getActivityId())))) {
            activityEngine.unfreeze(me.userId(), a.getActivityId());
        }
        // 教师可重新发布以刷新成绩，不重复通知全班。
        if ("graded".equals(a.getStatus())) return toView(a, me.userId());
        a.setStatus("graded");
        assignmentMapper.updateById(a);
        // 通知课程学生：成绩已发布（可查看 OI 成绩单）
        String typeLabel = "exam".equals(a.getType()) ? "考试" : "作业";
        if (!Boolean.TRUE.equals(a.getHidden())) notificationService.notifyMany(courseStudentIds(a.getCourseId()), "activity",
                typeLabel + "「" + a.getTitle() + "」成绩已发布",
                null, "/course/" + a.getCourseId(), "assignment", String.valueOf(a.getId()), me.userId());
        return toView(a, me.userId());
    }

    /**
     * 作业/考试成绩单（OI 榜即成绩单，复用比赛榜单）。
     * 教师/超管随时可见；学生需成绩已发布（graded）后可见。
     */
    public StandingView standings(AuthPrincipal me, Long id) {
        AssignmentEntity a = requireAssignment(id);
        requireMemberOrManager(me, a.getCourseId());
        if (!isCourseManager(me, a.getCourseId())) {
            requireStudentView(a);
            if (!"graded".equals(a.getStatus())) throw ApiException.forbidden("成绩尚未发布");
        }
        return activityEngine.statistics(me.userId(), a.getActivityId());
    }

    // ── 题目管理（成员可读题单；教师管理） ──

    public List<ActivityEngineFacade.ActivityProblemView> problems(AuthPrincipal me, Long id) {
        AssignmentEntity a = requireAssignment(id);
        requireMember(me, a.getCourseId());
        boolean manager = isCourseManager(me, a.getCourseId());
        if (!manager) requireStudentView(a);
        List<ActivityEngineFacade.ActivityProblemView> views =
                activityEngine.listProblems(me.userId(), a.getActivityId());
        // 学生视角过滤隐藏题（released=false，教师/超管可见全部），对齐做题上下文 released 校验
        if (!manager) {
            views = views.stream().filter(v -> Boolean.TRUE.equals(v.released())).toList();
        }
        return views;
    }

    @Transactional
    public AssignmentView addProblemFromAsset(AuthPrincipal me, Long id, int assetProblemId, String label) {
        AssignmentEntity a = forChange(me, id);
        activityEngine.addProblemFromAsset(me.userId(), a.getActivityId(), assetProblemId, label);
        return toView(a, me.userId());
    }

    @Transactional
    public String createProblem(AuthPrincipal me, Long id, Map<String, Object> payload) {
        AssignmentEntity a = forChange(me, id);
        return activityEngine.createContextProblem(me.userId(), a.getActivityId(), payload);
    }

    @Transactional
    public AssignmentView removeProblem(AuthPrincipal me, Long id, String problemId) {
        AssignmentEntity a = forChange(me, id);
        activityEngine.removeProblem(me.userId(), a.getActivityId(), problemId);
        return toView(a, me.userId());
    }

    /** 编辑题目引用（题号 label / 别名 aliasTitle / 可见性 released；分值由题目本身决定，不支持单独修改） */
    @Transactional
    public AssignmentView updateProblem(AuthPrincipal me, Long id, String problemId, Map<String, Object> patch) {
        AssignmentEntity a = forChange(me, id);
        activityEngine.updateProblem(me, a.getActivityId(), problemId, patch);
        return toView(a, me.userId());
    }

    /**
     * 删除作业/考试（仅未发布 draft 可删；发布后学生可能已参与，不允许删除）。
     * 级联清理活动题单/克隆题/提交等（比赛引擎 delete 语义，running/archived 拒绝）。
     */
    @Transactional
    public void delete(AuthPrincipal me, Long id) {
        AssignmentEntity a = forChange(me, id);
        if (!"draft".equals(a.getStatus())) {
            throw new ApiException(ErrorCode.CONFLICT, "仅未发布的作业/考试可以删除");
        }
        activityEngine.deleteActivity(me.userId(), a.getActivityId());
        assignmentMapper.deleteById(id);
    }

    // ── 统计/导出（教师/超管） ──

    public StandingView statistics(AuthPrincipal me, Long id) {
        AssignmentEntity a = requireAssignment(id);
        requireCourseManage(me, requireCourse(a.getCourseId()));
        StandingView sv = activityEngine.statistics(me.userId(), a.getActivityId());
        // 成绩页按课程全员展示：未提交学生补 0 分行（未参加考试的学生显示 0 分，而非不在列表）
        List<Long> students = courseStudentIds(a.getCourseId());
        if (students.isEmpty()) return sv;
        Set<String> present = sv.getRows() == null ? Set.of()
                : sv.getRows().stream().map(StandingView.StandingRowView::getUserId).collect(Collectors.toSet());
        List<StandingView.StandingRowView> rows = new ArrayList<>(sv.getRows() == null ? List.of() : sv.getRows());
        // 缺席（未提交）学生批量查一次用户信息，替代循环内逐条 selectById
        List<Long> missingUserIds = students.stream()
                .filter(uid -> !present.contains(String.valueOf(uid)))
                .toList();
        if (missingUserIds.isEmpty()) return sv;
        Map<Long, UserEntity> missingUsers = userMapper.selectBatchIds(missingUserIds).stream()
                .collect(Collectors.toMap(UserEntity::getId, u -> u));
        for (Long studentId : missingUserIds) {
            String uid = String.valueOf(studentId);
            UserEntity u = missingUsers.get(studentId);
            rows.add(StandingView.StandingRowView.builder()
                    .userId(uid)
                    .username(u == null ? null : u.getUsername())
                    .realName(u == null ? null : u.getRealName())
                    .className(u == null ? null : u.getClassName())
                    .solved(0)
                    .penalty(0)
                    .totalScore(0)
                    .cells(new LinkedHashMap<>())
                    .virtual(false)
                    .me(false)
                    .build());
        }
        return StandingView.builder()
                .frozen(sv.isFrozen())
                .freezeAt(sv.getFreezeAt())
                .updatedAt(sv.getUpdatedAt())
                .format(sv.getFormat())
                .rows(rows)
                .problemStats(sv.getProblemStats())
                .me(sv.getMe())
                .build();
    }

    /**
     * 课程统计（成员/超管可读）：作业/考试计数 + 题数 + 我的得分（榜单聚合）+ 班级平均分。
     * 得分数据复用比赛引擎榜单（StandingView），不重复维护成绩表。
     */
    public CourseStatsView courseStats(AuthPrincipal me, Long courseId) {
        requireCourse(courseId);
        requireMemberOrManager(me, courseId);
        boolean manager = isCourseManager(me, courseId);
        CourseAggregate agg = computeCourseStats(me, courseId, manager);
        Integer classAvg = null;
        long memberCount;
        if (manager) {
            List<Long> students = courseStudentIds(courseId);
            memberCount = students.size();
            // 班级均分按在班学生的累计分计算。未交计零，缺少整场榜单时不展示不完整的均分。
            int activities = agg.pending() + agg.closed() + agg.graded();
            if (!students.isEmpty() && activities > 0 && agg.scoreList().size() == activities) {
                classAvg = (int) Math.round(students.stream()
                        .mapToInt(uid -> agg.studentTotals().getOrDefault(uid.toString(), 0))
                        .average().orElseThrow());
            }
        } else {
            memberCount = memberMapper.selectCount(Wrappers.lambdaQuery(CourseMemberEntity.class)
                    .eq(CourseMemberEntity::getCourseId, courseId)
                    .eq(CourseMemberEntity::getRole, "student"));
        }
        // myScore = 所有已发布成绩（graded）考试的平均得分率 ×100（与主页聚合同一口径；无 graded 考试为 null）
        Integer myScore = null;
        List<Double> percents = collectExamScorePercents(agg.scoreList(), agg.assignmentFullScores());
        if (!percents.isEmpty()) {
            myScore = (int) Math.round(percents.stream().mapToDouble(Double::doubleValue).average().orElse(0));
        }
        return new CourseStatsView(agg.homework(), agg.exam(), agg.pending(), agg.closed(), agg.graded(),
                agg.problemIds().size(), myScore, agg.mySolved(), classAvg, memberCount, agg.scoreList());
    }

    /**
     * 我的课程聚合统计（学生端「我的课程」主页 KPI）：对当前用户所有成员课程做聚合。
     * 与单课 courseStats 同一口径（docs/16）：
     * - homework/exam 只计非草稿（学生视角草稿不可见，修掉草稿计入考试数的问题）
     * - pending=已发布(进行中)的作业/考试项数
     * - problemCount=各课程可见题单去重总数（跨课程可能共用题）
     * - solvedCount=我的已解决题数（跨课程去重）
     * 单课维度指标（myScore/classAvg/memberCount）不做跨课程相加，不进聚合。
     */
    public MyCourseStatsView myCourseStats(AuthPrincipal me) {
        if (me == null) throw ApiException.unauthorized();
        List<Long> memberCourseIds = memberMapper.selectList(Wrappers.lambdaQuery(CourseMemberEntity.class)
                        .eq(CourseMemberEntity::getUserId, me.userId()))
                .stream().map(CourseMemberEntity::getCourseId).distinct().toList();
        // 隐藏课程学生端不可见 → 不计入聚合（courseCount 与作业/考试/题目数保持一致口径）
        List<Long> courseIds = memberCourseIds.isEmpty() ? List.of()
                : courseMapper.selectList(Wrappers.lambdaQuery(CourseEntity.class)
                        .in(CourseEntity::getId, memberCourseIds)
                        .eq(CourseEntity::getHidden, false))
                .stream().map(CourseEntity::getId).toList();
        int homework = 0, exam = 0, pending = 0, solved = 0;
        List<Double> scorePercents = new ArrayList<>();
        Set<String> problemIds = new HashSet<>();
        for (Long courseId : courseIds) {
            CourseAggregate agg = computeCourseStats(me, courseId, false);
            homework += agg.homework();
            exam += agg.exam();
            pending += agg.pending();
            solved += agg.mySolved();
            problemIds.addAll(agg.problemIds());
            scorePercents.addAll(collectExamScorePercents(agg.scoreList(), agg.assignmentFullScores()));
        }
        Integer avgScore = scorePercents.isEmpty() ? null
                : (int) Math.round(scorePercents.stream().mapToDouble(Double::doubleValue).average().orElse(0));
        return new MyCourseStatsView(courseIds.size(), pending, homework, exam, problemIds.size(), solved, avgScore);
    }

    /**
     * 我的待办作业/考试（工作台待办卡片）：我加入课程的 published 且未截止
     * （已截止仅 allowLate 可补交时保留），按截止时间升序。替代前端 1+N 拉取后自行过滤。
     */
    public List<TodoView> myTodos(AuthPrincipal me) {
        if (me == null) throw ApiException.unauthorized();
        List<Long> memberCourseIds = memberMapper.selectList(Wrappers.lambdaQuery(CourseMemberEntity.class)
                        .eq(CourseMemberEntity::getUserId, me.userId()))
                .stream().map(CourseMemberEntity::getCourseId).distinct().toList();
        List<Long> courseIds = memberCourseIds.isEmpty() ? List.of()
                : courseMapper.selectList(Wrappers.lambdaQuery(CourseEntity.class)
                        .in(CourseEntity::getId, memberCourseIds)
                        .eq(CourseEntity::getHidden, false))
                .stream().map(CourseEntity::getId).toList();
        if (courseIds.isEmpty()) return List.of();
        Map<Long, String> courseNameById = courseMapper.selectList(Wrappers.lambdaQuery(CourseEntity.class)
                        .in(CourseEntity::getId, courseIds))
                .stream().collect(Collectors.toMap(CourseEntity::getId,
                        c -> c.getName() == null ? "" : c.getName(), (a, b) -> a));
        OffsetDateTime now = OffsetDateTime.now();
        List<TodoView> todos = new ArrayList<>();
        List<AssignmentEntity> assignments = assignmentMapper.selectList(Wrappers.lambdaQuery(AssignmentEntity.class)
                .in(AssignmentEntity::getCourseId, courseIds));
        for (AssignmentEntity a : assignments) {
            if (!"published".equals(a.getStatus())) continue;
            boolean ended = a.getEndsAt() != null && !now.isBefore(a.getEndsAt());
            if (ended && !Boolean.TRUE.equals(a.getAllowLate())) continue;
            int problemCount = a.getActivityId() == null ? 0
                    : activityEngine.listProblems(me.userId(), a.getActivityId()).size();
            todos.add(new TodoView(String.valueOf(a.getId()), String.valueOf(a.getCourseId()),
                    courseNameById.getOrDefault(a.getCourseId(), ""),
                    a.getTitle(), a.getType(), a.getStartsAt(), a.getEndsAt(), problemCount));
        }
        todos.sort(Comparator.comparing(TodoView::sortAt, Comparator.nullsLast(Comparator.naturalOrder())));
        return todos;
    }

    /** 待办作业/考试视图（工作台卡片展示字段；id/courseId 统一字符串，对齐全站 id 风格） */
    public record TodoView(String id, String courseId, String courseName, String title, String type,
                           OffsetDateTime startsAt, OffsetDateTime endsAt, Integer problemCount) {
        /** 排序时间：截止优先，无截止取开始（null 排最后） */
        public OffsetDateTime sortAt() {
            return endsAt() != null ? endsAt() : startsAt();
        }
    }

    /** 收集「已发布成绩考试」的得分率百分比：只统计 exam + graded（full 存在），未提交按 0 分（得分 0 → 0%） */
    private static List<Double> collectExamScorePercents(
            List<CourseStatsView.AssignmentScore> scoreList, Map<String, Integer> fullScores) {
        List<Double> percents = new ArrayList<>();
        for (CourseStatsView.AssignmentScore s : scoreList) {
            if (!"exam".equals(s.type())) continue;
            Integer full = fullScores.get(s.assignmentId());
            if (full != null && full > 0) {
                percents.add(s.score() * 100.0 / full);
            }
        }
        return percents;
    }

    /** 单课统计聚合中间结果（courseStats / myCourseStats 共用） */
    private record CourseAggregate(
            int homework, int exam, int pending, int closed, int graded,
            Set<String> problemIds, int myScore, int mySolved,
            Map<String, Integer> studentTotals, List<CourseStatsView.AssignmentScore> scoreList,
            Map<String, Integer> assignmentFullScores) {
    }

    /**
     * 单课聚合核心逻辑：作业/考试计数 + 题单去重 + 我的得分（榜单聚合）。
     * 学生视角（manager=false）草稿作业/考试不可见，不计入 homework/exam/题单。
     */
    private CourseAggregate computeCourseStats(AuthPrincipal me, Long courseId, boolean manager) {
        List<AssignmentEntity> rows = assignmentMapper.selectList(Wrappers.lambdaQuery(AssignmentEntity.class)
                .eq(AssignmentEntity::getCourseId, courseId));
        int homework = 0, exam = 0, pending = 0, closed = 0, graded = 0;
        Set<String> problemIds = new HashSet<>();
        int myScore = 0, mySolved = 0;
        Map<String, Integer> studentTotals = new java.util.HashMap<>();
        List<CourseStatsView.AssignmentScore> scoreList = new ArrayList<>();
        // 每 graded 作业的满分（题单分值求和；未配置分值的题按 100 兜底），供 avgScore 得分率计算
        Map<String, Integer> assignmentFullScores = new java.util.HashMap<>();
        String myUserId = String.valueOf(me.userId());
        for (AssignmentEntity a : rows) {
            String st = a.getStatus() == null ? "draft" : a.getStatus();
            // 学生视角：隐藏作业完全不计入统计（草稿由 status 语义天然排除后续计数/题单/得分）
            if (!manager && !studentVisible(a)) continue;
            boolean hiddenDraft = !manager && "draft".equals(st);
            if (!hiddenDraft) {
                if ("homework".equals(a.getType())) homework++;
                else if ("exam".equals(a.getType())) exam++;
            }
            switch (st) {
                case "published" -> pending++;
                case "closed" -> closed++;
                case "graded" -> graded++;
                default -> { }
            }
            if (a.getActivityId() == null) continue;
            // 题目总数应反映当前课程题单，而不应被“成绩是否发布”影响。
            // 学生仍遵守 draft 不可见语义。
            if (manager || !"draft".equals(st)) {
                try {
                    int full = 0;
                    for (ActivityEngineFacade.ActivityProblemView p : activityEngine.listProblems(me.userId(), a.getActivityId())) {
                        if (!manager && !Boolean.TRUE.equals(p.released())) continue;
                        if (p.problemId() != null) problemIds.add(p.problemId());
                        full += p.score() == null ? 100 : p.score();
                    }
                    if ("graded".equals(st)) assignmentFullScores.put(String.valueOf(a.getId()), full);
                } catch (Exception ignored) {
                    // 活动未就绪时跳过题数统计
                }
            }
            // 成绩可见性（docs/16）：成绩单教师发布（graded）后学生才可见；管理端随时可见。
            // 未发布/进行中的作业考试得分不计入学生视角的 myScore/scoreList/班级均分。
            if ("draft".equals(st) || (!manager && !"graded".equals(st))) continue;
            try {
                StandingView sv = activityEngine.statistics(me.userId(), a.getActivityId());
                int aScore = 0, aSolved = 0;
                for (StandingView.StandingRowView r : sv.getRows()) {
                    if (r.isVirtual()) continue;
                    int rs = r.getTotalScore() == null ? 0 : r.getTotalScore();
                    if (manager && r.getUserId() != null) {
                        studentTotals.merge(r.getUserId(), rs, Integer::sum);
                    }
                    if (myUserId.equals(r.getUserId())) {
                        aScore += rs;
                        // 通过的题数：ACM 用 state=ac；OI 用 score>0（引擎 OI 模式不累加 solved，从 cell 统计）
                        aSolved += countPassedCells(r.getCells());
                    }
                }
                myScore += aScore;
                mySolved += aSolved;
                scoreList.add(new CourseStatsView.AssignmentScore(
                        String.valueOf(a.getId()), a.getType(), aScore, aSolved));
            } catch (Exception ignored) {
                // 活动未就绪/未发布时跳过（题数/得分为 0 语义）
            }
        }
        return new CourseAggregate(homework, exam, pending, closed, graded,
                problemIds, myScore, mySolved, studentTotals, scoreList, assignmentFullScores);
    }

    /** 从榜单行 cells 统计「通过的题数」：ACM 判 state=ac，OI 判 score>0（引擎 OI 模式不累加 solved） */
    private static int countPassedCells(Map<String, Object> cells) {
        if (cells == null || cells.isEmpty()) return 0;
        int passed = 0;
        for (Object raw : cells.values()) {
            if (!(raw instanceof Map<?, ?> m)) continue;
            Object state = m.get("state");
            if ("ac".equals(state)) {
                passed++;
                continue;
            }
            Object score = m.get("score");
            if (score instanceof Number n && n.doubleValue() > 0) passed++;
        }
        return passed;
    }

    /**
     * 课程能力排行：全站学生按「所有课程 graded 考试的加权得分率 ×100」降序（跨课程聚合，不区分具体课程）。
     * 加权口径 = Σ(每场得分) / Σ(每场满分) ×100（按满分加权，大场权重大），与课程主页"课程均分"同源；
     * 仅统计有成绩记录的学生（未参加任何已发布成绩考试的不上榜）。
     */
    public List<CourseRankRow> courseAbilityRanking(long operatorId) {
        List<AssignmentEntity> exams = assignmentMapper.selectList(Wrappers.lambdaQuery(AssignmentEntity.class)
                .eq(AssignmentEntity::getType, "exam")
                .eq(AssignmentEntity::getStatus, "graded")
                .isNotNull(AssignmentEntity::getActivityId));
        Map<Long, long[]> sums = new HashMap<>(); // [scoreSum, fullSum]
        for (AssignmentEntity a : exams) {
            int full = 0;
            try {
                for (ActivityEngineFacade.ActivityProblemView p : activityEngine.listProblems(operatorId, a.getActivityId())) {
                    full += p.score() == null ? 100 : p.score();
                }
            } catch (Exception ignored) {
                continue;
            }
            if (full <= 0) continue;
            try {
                StandingView sv = activityEngine.statistics(operatorId, a.getActivityId());
                for (StandingView.StandingRowView r : sv.getRows()) {
                    if (r.isVirtual() || r.getUserId() == null) continue;
                    int rs = r.getTotalScore() == null ? 0 : r.getTotalScore();
                    sums.computeIfAbsent(Long.valueOf(r.getUserId()), k -> new long[2])[0] += rs;
                    sums.computeIfAbsent(Long.valueOf(r.getUserId()), k -> new long[2])[1] += full;
                }
            } catch (Exception ignored) {
                // 活动未就绪跳过该场
            }
        }
        List<CourseRankRow> rows = new ArrayList<>();
        sums.forEach((userId, v) -> {
            int score = v[1] <= 0 ? 0 : (int) Math.round(v[0] * 100.0 / v[1]);
            rows.add(new CourseRankRow(userId, score));
        });
        rows.sort(Comparator.comparingInt(CourseRankRow::score).reversed()
                .thenComparingLong(CourseRankRow::userId));
        return rows;
    }

    /** 课程排行单行（score = 加权得分率×100，0~100） */
    public record CourseRankRow(Long userId, int score) {
    }

    /** 我的课程聚合统计视图（学生端主页 KPI；avgScore=已发布成绩课程的平均得分，无成绩为 null） */
    public record MyCourseStatsView(int courseCount, int pendingCount, int homeworkCount,
                                    int examCount, int problemCount, int solvedCount, Integer avgScore) {
    }

    public String exportCsv(AuthPrincipal me, Long id) {
        return StandingCsv.format(statistics(me, id));
    }

    // ── 考试会话（成员可入场；教师监考） ──

    public Map<String, Object> examEnter(AuthPrincipal me, Long id) {
        AssignmentEntity a = requireExamCandidateAccess(me, id, "进入考试");
        return activityEngine.examEnter(me.userId(), a.getActivityId());
    }

    public Map<String, Object> examHeartbeat(AuthPrincipal me, Long id, Map<String, Object> body) {
        AssignmentEntity a = requireExamCandidateAccess(me, id, "继续考试");
        return activityEngine.examHeartbeat(me.userId(), a.getActivityId(), body);
    }

    public Map<String, Object> examHandIn(AuthPrincipal me, Long id, Map<String, Object> body) {
        AssignmentEntity a = requireExamCandidateAccess(me, id, "交卷");
        return activityEngine.examHandIn(me.userId(), a.getActivityId(), body);
    }

    public Map<String, Object> examEvents(AuthPrincipal me, Long id, List<Map<String, Object>> events) {
        AssignmentEntity a = requireExamCandidateAccess(me, id, "记录考试事件");
        return activityEngine.examEvents(me.userId(), a.getActivityId(), events);
    }

    public Map<String, Object> examProctor(AuthPrincipal me, Long id) {
        AssignmentEntity a = requireAssignment(id);
        requireCourseManage(me, requireCourse(a.getCourseId()));
        if (!"exam".equals(a.getType())) throw new ApiException(ErrorCode.VALIDATION_FAILED, "非考试类型");
        return activityEngine.examProctor(me.userId(), a.getActivityId());
    }

    // ── helpers ──

    private static OffsetDateTime parseTime(Object raw) {
        if (raw == null) return null;
        String s = String.valueOf(raw);
        if (s.isBlank()) return null;
        try {
            return OffsetDateTime.parse(s);
        } catch (DateTimeParseException e) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "时间格式不正确: " + s);
        }
    }

    private AssignmentEntity requireExamCandidateAccess(AuthPrincipal me, Long id, String action) {
        AssignmentEntity a = requireAssignment(id);
        // 超管（manage.all）豁免成员校验，可进场验题
        requireMemberOrManager(me, a.getCourseId());
        if (!"exam".equals(a.getType())) throw new ApiException(ErrorCode.VALIDATION_FAILED, "非考试类型");
        boolean manager = isCourseManager(me, a.getCourseId());
        if (!manager && !studentVisible(a)) throw ApiException.notFound("考试不存在");
        CourseEntity course = requireCourse(a.getCourseId());
        String courseStatus = course.getStatus() == null ? "draft" : course.getStatus();
        if ("archived".equals(courseStatus)) {
            throw new ApiException(ErrorCode.FORBIDDEN, "课程已归档");
        }
        // 管理员验题：豁免课程/考试状态与时间窗（对齐比赛模块 isManager 语义，docs/20）
        if (!manager) {
            if (!"published".equals(courseStatus)) {
                throw new ApiException(ErrorCode.FORBIDDEN, "课程未开放");
            }
            String status = a.getStatus() == null ? "draft" : a.getStatus();
            if (!"published".equals(status)) {
                throw new ApiException(ErrorCode.FORBIDDEN, switch (status) {
                    case "draft" -> "考试尚未发布";
                    case "closed" -> "考试已关闭";
                    case "graded" -> "成绩已发布，考试已结束";
                    case "archived" -> "考试已归档";
                    default -> "考试当前不可" + action;
                });
            }
            OffsetDateTime now = OffsetDateTime.now();
            if (a.getStartsAt() != null && now.isBefore(a.getStartsAt())) {
                throw new ApiException(ErrorCode.FORBIDDEN, "考试尚未开始");
            }
            if (a.getEndsAt() != null && !now.isBefore(a.getEndsAt())) {
                throw new ApiException(ErrorCode.FORBIDDEN, "考试已结束");
            }
        }
        return a;
    }
}
