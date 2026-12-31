package com.eduoj.course.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.common.security.Capability;
import com.eduoj.contest.engine.CourseAccessDecision;
import com.eduoj.contest.engine.CourseActivityAccess;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.security.ProblemSolveContextResult;
import com.eduoj.course.entity.AssignmentEntity;
import com.eduoj.course.entity.CourseEntity;
import com.eduoj.course.entity.CourseMemberEntity;
import com.eduoj.course.mapper.AssignmentMapper;
import com.eduoj.course.mapper.CourseMapper;
import com.eduoj.course.mapper.CourseMemberMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.security.core.context.SecurityContextHolder;

import java.util.Objects;

/**
 * 课程活动访问决策实现（docs/18 T15 + docs/19 P1-2）。
 *
 * <p>比赛 HTTP 端点对 {@code origin='course'} 的活动调用此决策：
 * 门禁 = course_members（加课码加入，docs/16），非成员 404 语义；
 * 成绩单可见性 = assignment.status == 'graded'（教师成绩发布按钮，AssignmentService.grade）。
 * 兼容入口与课程壳层共用 CourseProblemSolveContextHandler：
 * 仅 published + 时间窗内可提交（docs/19 P1-2，防 close/grade 后经比赛路径改分）。
 * 复用既有表与语义，不引入平行逻辑。
 */
@Component
@RequiredArgsConstructor
public class CourseActivityAccessImpl implements CourseActivityAccess {

    private final AssignmentMapper assignmentMapper;
    private final CourseMemberMapper memberMapper;
    private final CourseMapper courseMapper;
    private final CourseProblemSolveContextHandler courseProblems;

    @Override
    public CourseAccessDecision decide(long viewerId, String activityId) {
        AssignmentEntity assignment = findAssignment(activityId);
        if (assignment == null) {
            // activityId 无对应作业/考试：视为不存在（安全默认）
            return new CourseAccessDecision(false, false, false);
        }
        Long courseId = assignment.getCourseId();
        boolean manager = isCourseManager(viewerId, courseId);
        CourseEntity course = courseMapper.selectById(courseId);
        boolean member = manager || (course != null && "published".equals(course.getStatus()) && !Boolean.TRUE.equals(course.getHidden())
                && !Boolean.TRUE.equals(assignment.getHidden()) && !"draft".equals(assignment.getStatus())
                && !"archived".equals(assignment.getStatus()) && isMember(viewerId, courseId));
        boolean graded = "graded".equals(assignment.getStatus());
        return new CourseAccessDecision(manager, member, graded);
    }

    @Override
    public ProblemSolveContextResult resolveProblem(Long userId, Integer problemId, String activityId) {
        AssignmentEntity assignment = findAssignment(activityId);
        if (assignment == null || !("homework".equals(assignment.getType()) || "exam".equals(assignment.getType()))) {
            throw ApiException.notFound("作业/考试不存在");
        }
        var result = courseProblems.resolveForSolve(userId, problemId, assignment.getType(), assignment.getId().toString());
        if (!Objects.equals(activityId, result.getContext().getActivityId())) throw ApiException.notFound("课程活动不存在");
        // 保留旧客户端的路由和草稿标识，活动策略及时间窗由课程处理器提供。
        result.getContext().setContextType("contest");
        result.getContext().setContextId(activityId);
        return result;
    }

    private AssignmentEntity findAssignment(String activityId) {
        if (activityId == null || activityId.isBlank()) return null;
        return assignmentMapper.selectOne(Wrappers.lambdaQuery(AssignmentEntity.class)
                .eq(AssignmentEntity::getActivityId, activityId)
                .last("limit 1"));
    }

    @Override
    public Long resolveAssignmentId(String activityId) {
        AssignmentEntity a = findAssignment(activityId);
        return a == null ? null : a.getId();
    }

    private boolean isCourseManager(long viewerId, Long courseId) {
        if (isManageAll(viewerId)) return true; // 超管视为课程管理者（验题）
        CourseMemberEntity m = memberMapper.selectOne(Wrappers.lambdaQuery(CourseMemberEntity.class)
                .eq(CourseMemberEntity::getCourseId, courseId)
                .eq(CourseMemberEntity::getUserId, viewerId)
                .last("limit 1"));
        return m != null && ("owner".equals(m.getRole()) || "teacher".equals(m.getRole()));
    }

    /** 当前请求是否为课程全域管理（超管），对齐 CourseProblemSolveContextHandler */
    private boolean isManageAll(long viewerId) {
        Object principal = SecurityContextHolder.getContext().getAuthentication() == null
                ? null
                : SecurityContextHolder.getContext().getAuthentication().getPrincipal();
        return principal instanceof AuthPrincipal me
                && Objects.equals(me.userId(), viewerId)
                && me.can(Capability.COURSE_MANAGE_ALL);
    }

    private boolean isMember(long viewerId, Long courseId) {
        return memberMapper.selectCount(Wrappers.lambdaQuery(CourseMemberEntity.class)
                .eq(CourseMemberEntity::getCourseId, courseId)
                .eq(CourseMemberEntity::getUserId, viewerId)) > 0;
    }
}
