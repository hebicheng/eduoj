package com.eduoj.contest.engine;

/**
 * 课程活动访问决策 SPI（docs/18 T15 + docs/19 P1-2）。
 *
 * <p>定义在 contest 模块（比赛引擎侧），实现注册在 course 模块（Spring 注入）：
 * 比赛 HTTP 端点对 {@code origin='course'} 的活动按此决策判定访问权——
 * 非课程成员 404（不暴露存在性）、成绩单需课程成绩发布（graded）后才对学生可见；
 * 提交门控（decideSubmit）与课程壳层同一语义（assignment.status=published + 时间窗）。
 * contest 独立部署（无实现）时默认拒绝，防误开。</p>
 *
 * <p>比赛自身（origin=null）不经过此 SPI；课程模块内部经
 * {@link ActivityEngineFacade} 的调用不受影响（系统委托，课程侧已前置校验）。</p>
 */
public interface CourseActivityAccess {

    /**
     * 判定调用者对课程活动（对应 assignment.activity_id）的访问权。
     *
     * @param viewerId   调用者用户 id（匿名可传 0）
     * @param activityId 活动 id（比赛字符串 id）
     * @return 决策；activityId 无对应作业/考试时一律 false（安全默认）
     */
    CourseAccessDecision decide(long viewerId, String activityId);

    /**
     * 判定调用者能否向课程活动提交（docs/19 P1-2）。
     *
     * <p>比赛 HTTP 上下文（contextType=contest + activityId）提交课程活动时，
     * 必须与课程壳层同一语义门控：作业/考试状态为 published 且处于时间窗内才可提交；
     * 草稿/关闭/成绩已发布一律拒绝（防止 close/grade 后经比赛路径提交改分）。
     * activityId 无对应作业/考试时默认拒绝（安全默认）。
     */
    SubmitDecision decideSubmit(long userId, String activityId);

    /**
     * 解析课程活动对应的作业/考试 id（提交落库为 homework/exam + assignmentId，
     * 比赛题目列表按此归集课程提交以计算做题状态）。activityId 无对应作业时返回 null。
     */
    Long resolveAssignmentId(String activityId);
}
