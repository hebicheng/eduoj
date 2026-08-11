package com.eduoj.course.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.common.security.Capability;
import com.eduoj.contest.engine.CourseAccessDecision;
import com.eduoj.contest.engine.CourseActivityAccess;
import com.eduoj.contest.engine.SubmitDecision;
import com.eduoj.course.entity.AssignmentEntity;
import com.eduoj.course.entity.CourseEntity;
import com.eduoj.course.entity.CourseMemberEntity;
import com.eduoj.course.mapper.AssignmentMapper;
import com.eduoj.course.mapper.CourseMapper;
import com.eduoj.course.mapper.CourseMemberMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.security.core.context.SecurityContextHolder;

import java.time.OffsetDateTime;
import java.util.Objects;

/**
 * 课程活动访问决策实现（docs/18 T15 + docs/19 P1-2）。
 *
 * <p>比赛 HTTP 端点对 {@code origin='course'} 的活动调用此决策：
 * 门禁 = course_members（加课码加入，docs/16），非成员 404 语义；
 * 成绩单可见性 = assignment.status == 'graded'（教师成绩发布按钮，AssignmentService.grade）。
 * 提交门控（decideSubmit）与课程壳层 CourseProblemSolveContextHandler 同一语义：
 * 仅 published + 时间窗内可提交（docs/19 P1-2，防 close/grade 后经比赛路径改分）。
 * 复用既有表与语义，不引入平行逻辑。
 */
@Component
@RequiredArgsConstructor
public class CourseActivityAccessImpl implements CourseActivityAccess {

    private final AssignmentMapper assignmentMapper;
    private final CourseMemberMapper memberMapper;
    private final CourseMapper courseMapper;

    @Override
    public CourseAccessDecision decide(long viewerId, String activityId) {
        AssignmentEntity assignment = findAssignment(activityId);
        if (assignment == null) {
            // activityId 无对应作业/考试：视为不存在（安全默认）
            return new CourseAccessDecision(false, false, false);
        }
        Long courseId = assignment.getCourseId();
        boolean manager = isCourseManager(viewerId, courseId);
        boolean member = manager || isMember(viewerId, courseId);
        boolean graded = "graded".equals(assignment.getStatus());
        return new CourseAccessDecision(manager, member, graded);
    }

    @Override
    public SubmitDecision decideSubmit(long userId, String activityId) {
        if (userId <= 0) {
            return SubmitDecision.deny("需要登录后提交");
        }
        AssignmentEntity assignment = findAssignment(activityId);
        if (assignment == null) {
            return SubmitDecision.deny("作业/考试不存在");
        }
        // 管理员验题（docs/20，对齐比赛模块 isManager）：豁免发布状态与时间窗；课程归档仍拒绝
        if (isCourseManager(userId, assignment.getCourseId())) {
            CourseEntity c = courseMapper.selectById(assignment.getCourseId());
            if (c != null && "archived".equals(c.getStatus())) {
                return SubmitDecision.deny("课程已归档");
            }
            return SubmitDecision.allow();
        }
        // 课程状态：仅已发布课程可提交（与课程壳层对齐）
        CourseEntity course = courseMapper.selectById(assignment.getCourseId());
        String courseStatus = course == null || course.getStatus() == null ? "draft" : course.getStatus();
        if (!"published".equals(courseStatus)) {
            return SubmitDecision.deny("课程未开放");
        }
        // 作业/考试状态：仅 published 可提交
        String status = assignment.getStatus() == null ? "draft" : assignment.getStatus();
        if (!"published".equals(status)) {
            return SubmitDecision.deny(switch (status) {
                case "draft" -> "作业/考试尚未发布";
                case "closed" -> "作业/考试已关闭，停止提交";
                case "graded" -> "成绩已发布，停止提交";
                default -> "作业/考试当前不可提交";
            });
        }
        // 时间窗
        OffsetDateTime now = OffsetDateTime.now();
        if (assignment.getStartsAt() != null && now.isBefore(assignment.getStartsAt())) {
            return SubmitDecision.deny("作业/考试尚未开始");
        }
        if (assignment.getEndsAt() != null && !now.isBefore(assignment.getEndsAt())) {
            if ("exam".equals(assignment.getType())) {
                return SubmitDecision.deny("考试已结束");
            }
            if (Boolean.FALSE.equals(assignment.getAllowLate())) {
                return SubmitDecision.deny("已截止，不允许补交");
            }
            // 作业允许补交：截止后仍可提交（逾期标记）
        }
        return SubmitDecision.allow();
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
