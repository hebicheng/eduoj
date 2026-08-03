package com.eduoj.course.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.eduoj.common.error.ApiException;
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
import com.eduoj.contest.mapper.ContextProblemMapper;
import com.eduoj.contest.mapper.ContestMapper;
import com.eduoj.contest.service.ContestExamService;
import com.eduoj.problem.entity.ProblemEntity;
import com.eduoj.problem.mapper.ProblemMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.time.OffsetDateTime;
import java.util.List;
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
                .resultVisibility("full")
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
        List<ContextProblemEntity> refs = contextProblemMapper.selectList(Wrappers.lambdaQuery(ContextProblemEntity.class)
                .eq(ContextProblemEntity::getContextType, "contest")
                .eq(ContextProblemEntity::getContextId, activityId)
                .orderByAsc(ContextProblemEntity::getLabel));
        ContextProblemEntity currentRef = refs.stream()
                .filter(ref -> Objects.equals(ref.getProblemId(), problemId))
                .findFirst()
                .orElse(null);
        if (currentRef == null) throw ApiException.notFound("作业题不存在");

        // 考试需有效考试会话（入场后）
        if (isExam) {
            ContestEntity contest = contestMapper.selectById(activityId);
            if (contest != null) {
                contestExamService.requireActiveSession(userId, false, contest);
            }
        }

        OffsetDateTime now = OffsetDateTime.now();
        boolean canSubmit = userId != null;
        String rejectReason = null;
        if (userId == null) {
            canSubmit = false;
            rejectReason = "需要登录后提交";
        } else if (assignment.getStartsAt() != null && now.isBefore(assignment.getStartsAt())) {
            canSubmit = false;
            rejectReason = "作业/考试尚未开始";
        } else if (assignment.getEndsAt() != null && !now.isBefore(assignment.getEndsAt())) {
            if (isExam) {
                canSubmit = false;
                rejectReason = "考试已结束";
            }
            // 作业：截止后允许提交（逾期，成绩统计时标记）
        }

        ContextPolicy policy = ContextPolicy.builder()
                .canSubmit(canSubmit)
                .rejectReason(rejectReason)
                .resultVisibility("full")
                .canManageContext(isCourseManager(userId, course))
                .build();
        String windowStart = assignment.getStartsAt() == null ? null : assignment.getStartsAt().toString();
        String windowEnd = assignment.getEndsAt() == null ? null : assignment.getEndsAt().toString();
        return ProblemSolveContextResult.builder()
                .policy(policy)
                .context(ProblemContextView.builder()
                        .contextType(isExam ? "exam" : "homework")
                        .contextId(contextId)
                        .contextTitle(assignment.getTitle())
                        .examMode(isExam)
                        .label(currentRef.getLabel())
                        .aliasTitle(currentRef.getAliasTitle())
                        .score(currentRef.getScore())
                        .timeWindowStart(windowStart)
                        .timeWindowEnd(windowEnd)
                        .build())
                .navigation(buildNavigation(activityId, problemId, refs))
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

    private CourseEntity requireCourse(Long id) {
        CourseEntity course = courseMapper.selectById(id);
        if (course == null) throw ApiException.notFound("课程不存在");
        return course;
    }

    private void requireMember(Long userId, Long courseId) {
        if (userId == null) throw ApiException.unauthorized();
        CourseMemberEntity m = memberMapper.selectOne(Wrappers.lambdaQuery(CourseMemberEntity.class)
                .eq(CourseMemberEntity::getCourseId, courseId)
                .eq(CourseMemberEntity::getUserId, userId));
        if (m == null) throw ApiException.notFound("课程不存在"); // 非成员 404，不暴露存在性
    }

    private boolean isCourseManager(Long userId, CourseEntity course) {
        if (userId == null) return false;
        if (Objects.equals(course.getOwnerId(), userId)) return true;
        CourseMemberEntity m = memberMapper.selectOne(Wrappers.lambdaQuery(CourseMemberEntity.class)
                .eq(CourseMemberEntity::getCourseId, course.getId())
                .eq(CourseMemberEntity::getUserId, userId));
        return m != null && ("owner".equals(m.getRole()) || "teacher".equals(m.getRole()));
    }
}
