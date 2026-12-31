package com.eduoj.course.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.common.security.Capability;
import com.eduoj.common.security.ContextPolicy;
import com.eduoj.common.security.ProblemContextView;
import com.eduoj.common.security.ProblemSolveContextHandler;
import com.eduoj.common.security.ProblemSolveContextResult;
import com.eduoj.course.entity.AssignmentEntity;
import com.eduoj.course.entity.CourseEntity;
import com.eduoj.course.entity.CourseMemberEntity;
import com.eduoj.course.mapper.AssignmentMapper;
import com.eduoj.course.mapper.CourseMapper;
import com.eduoj.course.mapper.CourseMemberMapper;
import com.eduoj.contest.entity.ContextProblemEntity;
import com.eduoj.contest.entity.ContestEntity;
import com.eduoj.contest.entity.ContestStandingMetaEntity;
import com.eduoj.contest.mapper.ContextProblemMapper;
import com.eduoj.contest.mapper.ContestMapper;
import com.eduoj.contest.mapper.ContestStandingMetaMapper;
import com.eduoj.contest.service.ContestAccess;
import com.eduoj.contest.service.OiScore;
import com.eduoj.contest.service.ContestExamService;
import com.eduoj.problem.entity.ProblemEntity;
import com.eduoj.problem.mapper.ProblemMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * 课程/作业/考试做题上下文（docs/16 规则）：
 * 成员公开、外部不可见（非成员一律 404 语义）；作业取最高分/逾期可提交；考试交卷即定。
 * 作业/考试题单 = 比赛引擎活动题单（ContextProblem by activityId）。
 */
@Component
@RequiredArgsConstructor
public class CourseProblemSolveContextHandler implements ProblemSolveContextHandler {

    private final AssignmentMapper assignmentMapper;
    private final CourseMapper courseMapper;
    private final CourseMemberMapper memberMapper;
    private final ContextProblemMapper contextProblemMapper;
    private final ContestMapper contestMapper;
    private final ContestStandingMetaMapper standingMetaMapper;
    private final ContestExamService contestExamService;
    private final ProblemMapper problemMapper;

    @Override
    public boolean supports(String contextType) {
        return "course".equalsIgnoreCase(contextType)
                || "homework".equalsIgnoreCase(contextType)
                || "exam".equalsIgnoreCase(contextType);
    }

    @Override
    public ProblemSolveContextResult resolveForSolve(Long userId, Integer problemId, String contextType, String contextId) {
        if ("course".equalsIgnoreCase(contextType)) {
            return resolveCourseProblem(userId, problemId, contextId);
        }
        return resolveAssignmentProblem(userId, problemId, contextType, contextId);
    }

    /** 课程上下文：课程范围内题目（problems.source_context_type=course） */
    private ProblemSolveContextResult resolveCourseProblem(Long userId, Integer problemId, String contextId) {
        if (contextId == null || contextId.isBlank()) throw ApiException.notFound("课程不存在");
        CourseEntity course = requireCourse(Long.parseLong(contextId));
        requireMember(userId, course.getId());

        ProblemEntity problem = problemMapper.selectById(problemId);
        if (problem == null) throw ApiException.notFound("题目不存在");
        boolean belongs = "course".equals(problem.getSourceContextType())
                && Objects.equals(problem.getSourceContextId(), contextId);
        if (!belongs) throw ApiException.notFound("题目不属于该课程");

        ContextPolicy policy = ContextPolicy.builder()
                .canSubmit(userId != null)
                .rejectReason(userId == null ? "需要登录后提交" : null)
                .canManageContext(isCourseManager(userId, course))
                .build();
        return ProblemSolveContextResult.builder()
                .policy(policy)
                .context(ProblemContextView.builder()
                        .contextType("course")
                        .contextId(contextId)
                        .contextTitle(course.getName())
                        .build())
                .build();
    }

    /** 作业/考试上下文：contextId = assignment id */
    private ProblemSolveContextResult resolveAssignmentProblem(Long userId, Integer problemId, String contextType, String contextId) {
        if (contextId == null || contextId.isBlank()) throw ApiException.notFound("作业不存在");
        AssignmentEntity assignment;
        try {
            assignment = assignmentMapper.selectById(Long.parseLong(contextId));
        } catch (NumberFormatException e) {
            throw ApiException.notFound("作业不存在");
        }
        if (assignment == null) throw ApiException.notFound("作业不存在");
        CourseEntity course = requireCourse(assignment.getCourseId());
        requireMember(userId, course.getId()); // 非成员 404（不可见）

        boolean isExam = "exam".equalsIgnoreCase(contextType);
        if (isExam != "exam".equals(assignment.getType())) {
            throw ApiException.notFound("作业不存在");
        }

        // 活动题单（比赛引擎活动）
        String activityId = assignment.getActivityId();
        if (activityId == null) throw ApiException.notFound("作业尚未配置题目");
        boolean isManager = isCourseManager(userId, course); // 含超管（manage.all）
        List<ContextProblemEntity> refs = contextProblemMapper.selectList(Wrappers.lambdaQuery(ContextProblemEntity.class)
                .eq(ContextProblemEntity::getContextType, "contest")
                .eq(ContextProblemEntity::getContextId, activityId)
                .orderByAsc(ContextProblemEntity::getLabel));
        ContextProblemEntity currentRef = refs.stream()
                .filter(ref -> Objects.equals(ref.getProblemId(), problemId))
                .findFirst()
                .orElse(null);
        if (currentRef == null) throw ApiException.notFound("作业题不存在");
        // 隐藏题（released=false）：非管理视角拒绝读题与提交（对齐比赛 handler 的 released 校验）
        if (!isManager && !Boolean.TRUE.equals(currentRef.getReleased())) {
            throw ApiException.forbidden("该题尚未开放");
        }
        // 未发布（draft）作业/考试：非管理视角直接拒绝读题面（题目 id 自增可枚举，保持与题单一致不可见）
        String statusForDraftCheck = assignment.getStatus() == null ? "draft" : assignment.getStatus();
        if (!isManager && ("draft".equals(statusForDraftCheck) || "archived".equals(statusForDraftCheck)
                || Boolean.TRUE.equals(assignment.getHidden()) || Boolean.TRUE.equals(course.getHidden())
                || !"published".equals(course.getStatus()))) {
            throw ApiException.notFound("作业不存在");
        }

        OffsetDateTime now = OffsetDateTime.now();
        boolean canSubmit = userId != null;
        String rejectReason = null;
        // 门控（docs/20 修复，对齐比赛模块 isManager 语义）：
        // 管理员验题不受课程/作业状态与时间窗限制（archived 除外），产生 admin_test 提交、不进榜。
        String courseStatus = course.getStatus() == null ? "draft" : course.getStatus();
        String assignStatus = assignment.getStatus() == null ? "draft" : assignment.getStatus();
        if (userId == null) {
            canSubmit = false;
            rejectReason = "需要登录后提交";
        } else if ("archived".equals(courseStatus)) {
            canSubmit = false;
            rejectReason = "课程已归档";
        } else if (isManager) {
            canSubmit = true; // 管理员验题：不受时间窗/发布状态限制
        } else if (!"published".equals(courseStatus)) {
            canSubmit = false;
            rejectReason = "课程未开放";
        } else if (!"published".equals(assignStatus)) {
            canSubmit = false;
            rejectReason = switch (assignStatus) {
                case "draft" -> "作业/考试尚未发布";
                case "closed" -> "作业/考试已关闭，停止提交";
                case "graded" -> "成绩已发布，停止提交";
                default -> "作业/考试当前不可提交";
            };
        } else if (assignment.getStartsAt() != null && now.isBefore(assignment.getStartsAt())) {
            throw ApiException.forbidden("作业/考试尚未开始");
        } else if (assignment.getEndsAt() != null && !now.isBefore(assignment.getEndsAt())) {
            if (isExam) {
                canSubmit = false;
                rejectReason = "考试已结束";
            } else if (Boolean.FALSE.equals(assignment.getAllowLate())) {
                // 作业关闭补交：截止后拒绝提交
                canSubmit = false;
                rejectReason = "已截止，不允许补交";
            }
            // 作业（允许补交）：截止后仍可提交（逾期标记，成绩照常统计）
        }

        // 活动对应比赛（封榜强度依赖其 competitive 配置与 freeze_at）
        ContestEntity contest = contestMapper.selectById(activityId);
        if (contest == null || !"course".equals(contest.getOrigin())
                || Boolean.TRUE.equals(contest.getExamMode()) != isExam) {
            throw ApiException.conflict("课程任务与活动配置不一致");
        }
        if ("archived".equals(contest.getLifecycleStatus()) || "archived".equals(assignStatus)) {
            canSubmit = false;
            rejectReason = "活动已归档";
        }

        // 考试需有效考试会话（入场后）；管理员验题豁免（无需入场）；仅在状态机允许作答时校验 session，
        // 避免把"尚未开始/已关闭/成绩已发布"错误地提示成"请先确认进入考试"。
        if (isExam && canSubmit && !isManager) {
            contestExamService.requireActiveSession(userId, currentCanManageAll(userId), contest);
        }

        // 封榜隐藏门槛（hideOwnResult）：非管理员 + 封榜激活时，选手封榜后的提交只显示"已提交"；
        String freezeHiddenAt = null;
        if (!isManager && ContestAccess.freezeActive(contest) && ContestAccess.hideOwnResult(contest)) {
            ContestStandingMetaEntity meta = standingMetaMapper.selectById(contest.getId());
            if (meta == null || !Boolean.TRUE.equals(meta.getFrozen()) || meta.getFreezeAt() == null) {
                throw ApiException.conflict("封榜状态缺少持久化 freeze_at");
            }
            freezeHiddenAt = meta.getFreezeAt().toString();
        }

        ContextPolicy policy = ContextPolicy.builder()
                .canSubmit(canSubmit)
                .rejectReason(rejectReason)
                .judgeReportMode(resolveActivityJudgeReportMode(contest))
                .freezeHiddenAt(freezeHiddenAt)
                .canManageContext(isManager)
                .scoreConsumer("leaderboard")
                .contestRunKind(isManager ? "admin_test" : "official")
                .contestScoreEligible(!isManager)
                .maxSubmissions(isManager ? null : assignment.getMaxSubmissions())
                .homeworkDeadline(isExam ? null : assignment.getEndsAt())
                .problemDiscussionEnabled(ContestAccess.problemDiscussionEnabled(contest))
                .build();
        String windowStart = assignment.getStartsAt() == null ? null : assignment.getStartsAt().toString();
        String windowEnd = assignment.getEndsAt() == null ? null : assignment.getEndsAt().toString();
        return ProblemSolveContextResult.builder()
                .policy(policy)
                .context(ProblemContextView.builder()
                        .contextType(isExam ? "exam" : "homework")
                        .contextId(contextId)
                        .activityId(activityId)
                        .contextTitle(assignment.getTitle())
                        .examMode(isExam)
                        .label(currentRef.getLabel())
                        .aliasTitle(currentRef.getAliasTitle())
                        .score(currentRef.getScore() == null ? null : OiScore.fullScore(currentRef.getScore(), currentRef.getWeight()))
                        .timeWindowStart(windowStart)
                        .timeWindowEnd(windowEnd)
                        .build())
                .navigation(buildNavigation(activityId, problemId, isManager ? refs : refs.stream()
                        .filter(ref -> Boolean.TRUE.equals(ref.getReleased())).toList()))
                .build();
    }

    private com.eduoj.common.security.ProblemNavigationView buildNavigation(String activityId, Integer problemId, List<ContextProblemEntity> refs) {
        int currentIndex = -1;
        for (int i = 0; i < refs.size(); i++) {
            if (Objects.equals(refs.get(i).getProblemId(), problemId)) {
                currentIndex = i;
                break;
            }
        }
        String prevId = currentIndex > 0 ? String.valueOf(refs.get(currentIndex - 1).getProblemId()) : null;
        String nextId = currentIndex >= 0 && currentIndex < refs.size() - 1 ? String.valueOf(refs.get(currentIndex + 1).getProblemId()) : null;
        return com.eduoj.common.security.ProblemNavigationView.builder()
                .prevProblemId(prevId)
                .nextProblemId(nextId)
                .total(refs.size())
                .currentIndex(currentIndex)
                .build();
    }

    /** 作业/考试底层活动（比赛引擎）的判题返回粒度；无配置返回 null（题目 reportMode=inherit 时回退系统默认实时）。 */
    private String resolveActivityJudgeReportMode(ContestEntity contest) {
        if (contest == null || contest.getCompetitiveConfig() == null) return null;
        Object raw = contest.getCompetitiveConfig().get("judgeReportMode");
        if ("batch".equalsIgnoreCase(String.valueOf(raw))) return "batch";
        if ("realtime".equalsIgnoreCase(String.valueOf(raw))) return "realtime";
        return null;
    }

    private CourseEntity requireCourse(Long id) {
        CourseEntity course = courseMapper.selectById(id);
        if (course == null) throw ApiException.notFound("课程不存在");
        return course;
    }

    private void requireMember(Long userId, Long courseId) {
        if (userId == null) throw ApiException.unauthorized();
        if (currentCanManageAll(userId)) return; // 超管（manage.all）可看/可验题任何课程
        CourseMemberEntity m = memberMapper.selectOne(Wrappers.lambdaQuery(CourseMemberEntity.class)
                .eq(CourseMemberEntity::getCourseId, courseId)
                .eq(CourseMemberEntity::getUserId, userId));
        if (m == null) throw ApiException.notFound("课程不存在"); // 非成员 404，不暴露存在性
    }

    private boolean isCourseManager(Long userId, CourseEntity course) {
        if (userId == null) return false;
        if (currentCanManageAll(userId)) return true; // 超管视为课程管理者（验题 admin_test）
        if (Objects.equals(course.getOwnerId(), userId)) return true;
        CourseMemberEntity m = memberMapper.selectOne(Wrappers.lambdaQuery(CourseMemberEntity.class)
                .eq(CourseMemberEntity::getCourseId, course.getId())
                .eq(CourseMemberEntity::getUserId, userId));
        return m != null && ("owner".equals(m.getRole()) || "teacher".equals(m.getRole()));
    }

    /** 当前请求是否为课程全域管理（超管），对齐比赛模块 handler 的 currentCanManageAll */
    private boolean currentCanManageAll(Long userId) {
        Object principal = org.springframework.security.core.context.SecurityContextHolder.getContext().getAuthentication() == null
                ? null
                : org.springframework.security.core.context.SecurityContextHolder.getContext().getAuthentication().getPrincipal();
        return principal instanceof AuthPrincipal me
                && Objects.equals(me.userId(), userId)
                && me.can(Capability.COURSE_MANAGE_ALL);
    }
}
