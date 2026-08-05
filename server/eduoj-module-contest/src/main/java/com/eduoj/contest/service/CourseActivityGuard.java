package com.eduoj.contest.service;

import com.eduoj.common.error.ApiException;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.common.security.Capability;
import com.eduoj.contest.engine.CourseAccessDecision;
import com.eduoj.contest.engine.CourseActivityAccess;
import com.eduoj.contest.entity.ContestEntity;
import com.eduoj.contest.mapper.ContestMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;

/**
 * 课程活动访问门禁（docs/18 T15）。
 *
 * <p>比赛 HTTP 端点在进入 Service 前先经此门禁：对 {@code origin='course'} 的活动
 * 按课程成员关系与成绩发布状态判定（复用 course 模块 {@link CourseActivityAccess} 实现），
 * 非课程成员 404（不暴露存在性）、成绩单未发布对学生 403；超管（contest.manage.all）放行。
 *
 * <p>仅作用于 HTTP 外部路径（Controller/上下文 Handler）；课程模块经
 * ActivityEngineFacade 的系统委托调用不经过此门禁（课程侧已前置校验）。
 */
@Component
@RequiredArgsConstructor
public class CourseActivityGuard {

    private final ContestMapper contestMapper;
    private final ObjectProvider<CourseActivityAccess> courseActivityAccessProvider;

    /**
     * 课程活动读取门禁。非课程活动直接放行。
     *
     * @param me                     当前登录用户（匿名为 null）
     * @param contestId              比赛/活动 id
     * @param requireGradesPublished 是否要求成绩已发布（true 用于成绩单/榜单读取）
     */
    public void guardCourseRead(AuthPrincipal me, String contestId, boolean requireGradesPublished) {
        guardCourseRead(me == null ? null : me.userId(),
                me != null && me.can(Capability.CONTEST_MANAGE_ALL),
                contestId, requireGradesPublished);
    }

    /**
     * 课程活动读取门禁（无 AuthPrincipal 时用 userId + canManageAll）。
     */
    public void guardCourseRead(Long userId, boolean canManageAll, String contestId, boolean requireGradesPublished) {
        ContestEntity contest = contestMapper.selectById(contestId);
        if (contest == null || !"course".equals(contest.getOrigin())) {
            return; // 非课程活动：交还比赛自身逻辑（mustContest 404 或正常读取）
        }
        if (canManageAll) {
            return; // 超管（contest.manage.all）放行：比赛管理端可读任何活动
        }
        CourseActivityAccess access = courseActivityAccessProvider.getIfAvailable();
        if (access == null) {
            // contest 独立部署（无 course 模块实现）：课程活动不应存在，安全默认拒绝
            throw ApiException.notFound("比赛不存在");
        }
        long viewerId = userId == null ? 0L : userId;
        CourseAccessDecision decision = access.decide(viewerId, contestId);
        if (!decision.courseManager() && !decision.member()) {
            throw ApiException.notFound("比赛不存在"); // 非课程成员：404 语义，不暴露存在性
        }
        if (requireGradesPublished && !decision.courseManager() && !decision.gradesPublished()) {
            throw ApiException.forbidden("成绩尚未发布"); // 学生需课程成绩发布后可见成绩单
        }
    }

    /**
     * 管理写端点课程活动拦截（docs/19 P1-1）。
     *
     * <p>课程活动的生命周期/配置/封榜/终榜/题目管理只能经课程模块
     * （ActivityEngineFacade 系统委托，课程侧已前置校验）执行；比赛 HTTP 管理端点
     * 对 {@code origin='course'} 的活动一律拒绝——防止 freeze 产出空冻结榜破坏成绩单、
     * copy 丢失 origin 生成公开比赛泄露课程题、delete 致 assignments.activity_id 悬空、
     * PATCH 绕过课程壳层改活动配置等。无差别拦截（超管亦拦，管理走课程侧）。
     */
    public void guardCourseManageBlocked(String contestId) {
        ContestEntity contest = contestMapper.selectById(contestId);
        if (contest != null && "course".equals(contest.getOrigin())) {
            throw ApiException.forbidden("课程活动请通过课程管理");
        }
    }
}
