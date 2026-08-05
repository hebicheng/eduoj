package com.eduoj.course.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.common.security.Capability;
import com.eduoj.contest.dto.StandingView;
import com.eduoj.contest.engine.ActivityEngineFacade;
import com.eduoj.course.dto.AssignmentView;
import com.eduoj.course.dto.CourseStatsView;
import com.eduoj.course.entity.AssignmentEntity;
import com.eduoj.course.entity.CourseEntity;
import com.eduoj.course.entity.CourseMemberEntity;
import com.eduoj.course.mapper.AssignmentMapper;
import com.eduoj.course.mapper.CourseMapper;
import com.eduoj.course.mapper.CourseMemberMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 作业/考试（docs/16 规则）：成员公开、外部不可见（非成员 404）；
 * 活动载体复用比赛引擎（ActivityEngineFacade）；作业不计 Rating。
 */
@Service
@RequiredArgsConstructor
public class AssignmentService {

    private static final Set<String> TYPES = Set.of("homework", "exam");
    private static final Set<String> STATUSES = Set.of("draft", "published", "closed", "graded");

    private final AssignmentMapper assignmentMapper;
    private final CourseMapper courseMapper;
    private final CourseMemberMapper memberMapper;
    private final ActivityEngineFacade activityEngine;

    // ── 权限 ──

    private CourseEntity requireCourse(Long courseId) {
        CourseEntity c = courseMapper.selectById(courseId);
        if (c == null) throw new ApiException(ErrorCode.NOT_FOUND, "课程不存在");
        return c;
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

    /** 成员校验：非成员一律 404（不可见语义） */
    private void requireMember(AuthPrincipal me, Long courseId) {
        if (me == null) throw ApiException.unauthorized();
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

    private AssignmentView toView(AssignmentEntity a, long operatorId) {
        long problemCount = 0;
        if (a.getActivityId() != null) {
            try {
                problemCount = activityEngine.listProblems(operatorId, a.getActivityId()).size();
            } catch (Exception ignored) {
                // 活动未就绪时题数为 0
            }
        }
        return new AssignmentView(String.valueOf(a.getId()), String.valueOf(a.getCourseId()),
                a.getType(), a.getTitle(), a.getDescription(), a.getStatus(),
                a.getStartsAt() == null ? null : a.getStartsAt().toString(),
                a.getEndsAt() == null ? null : a.getEndsAt().toString(),
                a.getActivityId(), (int) problemCount,
                a.getAllowLate() == null ? Boolean.TRUE : a.getAllowLate(), a.getMaxSubmissions());
    }

    // ── 查询 ──

    /** 课程作业/考试列表（成员可见；非成员 404）。草稿仅管理端可见，学生看不到未发布的作业/考试 */
    public List<AssignmentView> list(AuthPrincipal me, Long courseId) {
        requireCourse(courseId);
        requireMember(me, courseId);
        boolean manager = isCourseManager(me, courseId);
        List<AssignmentEntity> rows = assignmentMapper.selectList(new LambdaQueryWrapper<AssignmentEntity>()
                .eq(AssignmentEntity::getCourseId, courseId)
                .orderByDesc(AssignmentEntity::getCreatedAt));
        return rows.stream()
                .filter(a -> manager || !"draft".equals(a.getStatus()))
                .map(a -> toView(a, me.userId())).toList();
    }

    public AssignmentView get(AuthPrincipal me, Long id) {
        AssignmentEntity a = requireAssignment(id);
        requireMember(me, a.getCourseId());
        // 学生视角草稿作业不可见（404 语义）；管理端可见
        if (!isCourseManager(me, a.getCourseId()) && "draft".equals(a.getStatus())) {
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
        boolean examMode = "exam".equals(type);
        // 时间 key 统一：前端发 endsAt，兼容旧 endAt
        OffsetDateTime startsAt = parseTime(payload.get("startsAt"));
        Object rawEnd = payload.containsKey("endsAt") ? payload.get("endsAt") : payload.get("endAt");
        OffsetDateTime endsAt = parseTime(rawEnd);
        // 考试为定时制，不允许逾期提交（allowLate 恒 false）；作业默认允许补交
        boolean allowLate = examMode ? false
                : payload.get("allowLate") == null ? Boolean.TRUE : Boolean.parseBoolean(String.valueOf(payload.get("allowLate")));

        String activityId = activityEngine.createActivity(me.userId(),
                new ActivityEngineFacade.ActivitySpec(
                        title,
                        payload.get("description") == null ? null : String.valueOf(payload.get("description")),
                        examMode,
                        startsAt,
                        endsAt));

        AssignmentEntity a = new AssignmentEntity();
        a.setCourseId(courseId);
        a.setType(type);
        a.setTitle(title.trim());
        a.setDescription(payload.get("description") == null ? null : String.valueOf(payload.get("description")));
        a.setStatus("draft");
        a.setStartsAt(startsAt);
        a.setEndsAt(endsAt);
        a.setActivityId(activityId);
        a.setAllowLate(allowLate);
        Object maxSub = payload.get("maxSubmissions");
        a.setMaxSubmissions(maxSub == null || String.valueOf(maxSub).isBlank() ? null : Integer.parseInt(String.valueOf(maxSub)));
        a.setCreatedBy(me.userId());
        a.setCreatedAt(OffsetDateTime.now());
        assignmentMapper.insert(a);
        return toView(a, me.userId());
    }

    public AssignmentView update(AuthPrincipal me, Long id, Map<String, Object> payload) {
        AssignmentEntity a = requireAssignment(id);
        requireCourseManage(me, requireCourse(a.getCourseId()));
        if (payload.containsKey("title") && payload.get("title") != null) {
            String t = String.valueOf(payload.get("title")).trim();
            if (t.isBlank()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "标题不能为空");
            a.setTitle(t);
        }
        if (payload.containsKey("description")) {
            Object v = payload.get("description");
            a.setDescription(v == null ? null : String.valueOf(v));
        }
        if (payload.containsKey("startsAt") || payload.containsKey("endsAt") || payload.containsKey("endAt")) {
            if (payload.containsKey("startsAt")) a.setStartsAt(parseTime(payload.get("startsAt")));
            Object rawEnd = payload.containsKey("endsAt") ? payload.get("endsAt") : payload.get("endAt");
            if (payload.containsKey("endsAt") || payload.containsKey("endAt")) a.setEndsAt(parseTime(rawEnd));
            // 同步活动（比赛引擎）时间窗，保证列表/详情两端状态一致
            activityEngine.updateActivityWindow(me.userId(), a.getActivityId(), a.getStartsAt(), a.getEndsAt());
        }
        if (payload.containsKey("allowLate")) {
            boolean allow = Boolean.parseBoolean(String.valueOf(payload.get("allowLate")));
            // 考试定时制恒不允许补交
            a.setAllowLate("exam".equals(a.getType()) ? false : allow);
        }
        if (payload.containsKey("maxSubmissions")) {
            Object maxSub = payload.get("maxSubmissions");
            a.setMaxSubmissions(maxSub == null || String.valueOf(maxSub).isBlank() ? null : Integer.parseInt(String.valueOf(maxSub)));
        }
        assignmentMapper.updateById(a);
        return toView(a, me.userId());
    }

    public AssignmentView publish(AuthPrincipal me, Long id) {
        AssignmentEntity a = requireAssignment(id);
        requireCourseManage(me, requireCourse(a.getCourseId()));
        activityEngine.publish(me.userId(), a.getActivityId());
        a.setStatus("published");
        assignmentMapper.updateById(a);
        return toView(a, me.userId());
    }

    public AssignmentView close(AuthPrincipal me, Long id) {
        AssignmentEntity a = requireAssignment(id);
        requireCourseManage(me, requireCourse(a.getCourseId()));
        a.setStatus("closed");
        assignmentMapper.updateById(a);
        return toView(a, me.userId());
    }

    public AssignmentView archive(AuthPrincipal me, Long id) {
        AssignmentEntity a = requireAssignment(id);
        requireCourseManage(me, requireCourse(a.getCourseId()));
        activityEngine.archive(me.userId(), a.getActivityId());
        a.setStatus("archived");
        assignmentMapper.updateById(a);
        return toView(a, me.userId());
    }

    /** 发布成绩（教师/超管）：状态置 graded，学生端成绩单随之可见 */
    public AssignmentView grade(AuthPrincipal me, Long id) {
        AssignmentEntity a = requireAssignment(id);
        requireCourseManage(me, requireCourse(a.getCourseId()));
        a.setStatus("graded");
        assignmentMapper.updateById(a);
        return toView(a, me.userId());
    }

    /**
     * 作业/考试成绩单（OI 榜即成绩单，复用比赛榜单）。
     * 教师/超管随时可见；学生需成绩已发布（graded）后可见。
     */
    public StandingView standings(AuthPrincipal me, Long id) {
        AssignmentEntity a = requireAssignment(id);
        requireMemberOrManager(me, a.getCourseId());
        if (!isCourseManager(me, a.getCourseId()) && !"graded".equals(a.getStatus())) {
            throw new ApiException(ErrorCode.FORBIDDEN, "成绩尚未发布");
        }
        return activityEngine.statistics(me.userId(), a.getActivityId());
    }

    // ── 题目管理（成员可读题单；教师管理） ──

    public List<ActivityEngineFacade.ActivityProblemView> problems(AuthPrincipal me, Long id) {
        AssignmentEntity a = requireAssignment(id);
        requireMember(me, a.getCourseId());
        return activityEngine.listProblems(me.userId(), a.getActivityId());
    }

    public AssignmentView addProblemFromAsset(AuthPrincipal me, Long id, int assetProblemId, String label) {
        AssignmentEntity a = requireAssignment(id);
        requireCourseManage(me, requireCourse(a.getCourseId()));
        activityEngine.addProblemFromAsset(me.userId(), a.getActivityId(), assetProblemId, label);
        return toView(a, me.userId());
    }

    public String createProblem(AuthPrincipal me, Long id, Map<String, Object> payload) {
        AssignmentEntity a = requireAssignment(id);
        requireCourseManage(me, requireCourse(a.getCourseId()));
        return activityEngine.createContextProblem(me.userId(), a.getActivityId(), payload);
    }

    public AssignmentView removeProblem(AuthPrincipal me, Long id, String problemId) {
        AssignmentEntity a = requireAssignment(id);
        requireCourseManage(me, requireCourse(a.getCourseId()));
        activityEngine.removeProblem(me.userId(), a.getActivityId(), problemId);
        return toView(a, me.userId());
    }

    // ── 统计/导出（教师/超管） ──

    public Object statistics(AuthPrincipal me, Long id) {
        AssignmentEntity a = requireAssignment(id);
        requireCourseManage(me, requireCourse(a.getCourseId()));
        return activityEngine.statistics(me.userId(), a.getActivityId());
    }

    /**
     * 课程统计（成员/超管可读）：作业/考试计数 + 题数 + 我的得分（榜单聚合）+ 班级平均分。
     * 得分数据复用比赛引擎榜单（StandingView），不重复维护成绩表。
     */
    public CourseStatsView courseStats(AuthPrincipal me, Long courseId) {
        requireCourse(courseId);
        requireMemberOrManager(me, courseId);
        List<AssignmentEntity> rows = assignmentMapper.selectList(Wrappers.lambdaQuery(AssignmentEntity.class)
                .eq(AssignmentEntity::getCourseId, courseId));
        int homework = 0, exam = 0, pending = 0, closed = 0, graded = 0;
        Set<String> problemIds = new HashSet<>();
        int myScore = 0, mySolved = 0;
        List<Integer> studentScores = new ArrayList<>();
        List<CourseStatsView.AssignmentScore> scoreList = new ArrayList<>();
        String myUserId = String.valueOf(me.userId());
        boolean manager = isCourseManager(me, courseId);
        for (AssignmentEntity a : rows) {
            if ("homework".equals(a.getType())) homework++;
            else if ("exam".equals(a.getType())) exam++;
            switch (a.getStatus() == null ? "draft" : a.getStatus()) {
                case "published" -> pending++;
                case "closed" -> closed++;
                case "graded" -> graded++;
                default -> { }
            }
            if (a.getActivityId() == null) continue;
            // 成绩可见性（docs/16）：成绩单教师发布（graded）后学生才可见；管理端随时可见。
            // 未发布/进行中的作业考试得分不计入学生视角的 myScore/scoreList/班级均分。
            if (!manager && !"graded".equals(a.getStatus())) continue;
            try {
                StandingView sv = activityEngine.statistics(me.userId(), a.getActivityId());
                int aScore = 0, aSolved = 0;
                for (StandingView.StandingRowView r : sv.getRows()) {
                    if (r.isVirtual()) continue;
                    int rs = r.getTotalScore() == null ? 0 : r.getTotalScore();
                    int rv = r.getSolved() == null ? 0 : r.getSolved();
                    studentScores.add(rs);
                    if (myUserId.equals(r.getUserId())) {
                        aScore += rs;
                        aSolved += rv;
                    }
                }
                myScore += aScore;
                mySolved += aSolved;
                scoreList.add(new CourseStatsView.AssignmentScore(
                        String.valueOf(a.getId()), aScore, aSolved));
                for (ActivityEngineFacade.ActivityProblemView p : activityEngine.listProblems(me.userId(), a.getActivityId())) {
                    if (p.problemId() != null) problemIds.add(p.problemId());
                }
            } catch (Exception ignored) {
                // 活动未就绪/未发布时跳过（题数/得分为 0 语义）
            }
        }
        Integer classAvg = null;
        if (!studentScores.isEmpty()) {
            classAvg = (int) Math.round(studentScores.stream().mapToInt(Integer::intValue).average().orElse(0));
        }
        long memberCount = memberMapper.selectCount(Wrappers.lambdaQuery(CourseMemberEntity.class)
                .eq(CourseMemberEntity::getCourseId, courseId));
        return new CourseStatsView(homework, exam, pending, closed, graded,
                problemIds.size(), myScore, mySolved, classAvg, memberCount, scoreList);
    }

    public String exportCsv(AuthPrincipal me, Long id) {
        AssignmentEntity a = requireAssignment(id);
        requireCourseManage(me, requireCourse(a.getCourseId()));
        return activityEngine.exportCsv(me.userId(), a.getActivityId());
    }

    // ── 考试会话（成员可入场；教师监考） ──

    public Map<String, Object> examEnter(AuthPrincipal me, Long id) {
        AssignmentEntity a = requireAssignment(id);
        requireMember(me, a.getCourseId());
        if (!"exam".equals(a.getType())) throw new ApiException(ErrorCode.VALIDATION_FAILED, "非考试类型");
        return activityEngine.examEnter(me.userId(), a.getActivityId());
    }

    public Map<String, Object> examHeartbeat(AuthPrincipal me, Long id, Map<String, Object> body) {
        AssignmentEntity a = requireAssignment(id);
        requireMember(me, a.getCourseId());
        return activityEngine.examHeartbeat(me.userId(), a.getActivityId(), body);
    }

    public Map<String, Object> examHandIn(AuthPrincipal me, Long id, Map<String, Object> body) {
        AssignmentEntity a = requireAssignment(id);
        requireMember(me, a.getCourseId());
        return activityEngine.examHandIn(me.userId(), a.getActivityId(), body);
    }

    public Map<String, Object> examEvents(AuthPrincipal me, Long id, List<Map<String, Object>> events) {
        AssignmentEntity a = requireAssignment(id);
        requireMember(me, a.getCourseId());
        return activityEngine.examEvents(me.userId(), a.getActivityId(), events);
    }

    public Map<String, Object> examProctor(AuthPrincipal me, Long id) {
        AssignmentEntity a = requireAssignment(id);
        requireCourseManage(me, requireCourse(a.getCourseId()));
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
}
