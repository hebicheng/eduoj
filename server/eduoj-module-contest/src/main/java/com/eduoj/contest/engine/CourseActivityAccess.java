package com.eduoj.contest.engine;

/**
 * 课程活动访问决策 SPI（docs/18 T15）。
 *
 * <p>定义在 contest 模块（比赛引擎侧），实现注册在 course 模块（Spring 注入）：
 * 比赛 HTTP 端点对 {@code origin='course'} 的活动按此决策判定访问权——
 * 非课程成员 404（不暴露存在性）、成绩单需课程成绩发布（graded）后才对学生可见。
 * contest 独立部署（无实现）时默认拒绝，防误开。</p>
 *
 * <p>比赛自身（origin=null）不经过此 SPI；课程模块内部经
 * {@link ActivityEngineFacade} 的调用不受影响（系统委托，课程侧已前置校验）。</p>
 */
public interface CourseActivityAccess {

    /** 课程活动访问决策 */
    record CourseAccessDecision(boolean courseManager, boolean member, boolean gradesPublished) {
    }

    /**
     * 判定调用者对课程活动（对应 assignment.activity_id）的访问权。
     *
     * @param viewerId   调用者用户 id（匿名可传 0）
     * @param activityId 活动 id（比赛字符串 id）
     * @return 决策；activityId 无对应作业/考试时一律 false（安全默认）
     */
    CourseAccessDecision decide(long viewerId, String activityId);
}
