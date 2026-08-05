package com.eduoj.course.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.eduoj.contest.engine.CourseActivityAccess;
import com.eduoj.course.entity.AssignmentEntity;
import com.eduoj.course.entity.CourseMemberEntity;
import com.eduoj.course.mapper.AssignmentMapper;
import com.eduoj.course.mapper.CourseMemberMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/**
 * 课程活动访问决策实现（docs/18 T15）。
 *
 * <p>比赛 HTTP 端点对 {@code origin='course'} 的活动调用此决策：
 * 门禁 = course_members（加课码加入，docs/16），非成员 404 语义；
 * 成绩单可见性 = assignment.status == 'graded'（教师成绩发布按钮，AssignmentService.grade）。
 * 复用既有表与语义，不引入平行逻辑。
 */
@Component
@RequiredArgsConstructor
public class CourseActivityAccessImpl implements CourseActivityAccess {

    private final AssignmentMapper assignmentMapper;
    private final CourseMemberMapper memberMapper;

    @Override
    public CourseAccessDecision decide(long viewerId, String activityId) {
        AssignmentEntity assignment = assignmentMapper.selectOne(Wrappers.lambdaQuery(AssignmentEntity.class)
                .eq(AssignmentEntity::getActivityId, activityId)
                .last("limit 1"));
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

    private boolean isCourseManager(long viewerId, Long courseId) {
        CourseMemberEntity m = memberMapper.selectOne(Wrappers.lambdaQuery(CourseMemberEntity.class)
                .eq(CourseMemberEntity::getCourseId, courseId)
                .eq(CourseMemberEntity::getUserId, viewerId)
                .last("limit 1"));
        return m != null && ("owner".equals(m.getRole()) || "teacher".equals(m.getRole()));
    }

    private boolean isMember(long viewerId, Long courseId) {
        return memberMapper.selectCount(Wrappers.lambdaQuery(CourseMemberEntity.class)
                .eq(CourseMemberEntity::getCourseId, courseId)
                .eq(CourseMemberEntity::getUserId, viewerId)) > 0;
    }
}
