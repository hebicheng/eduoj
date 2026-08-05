package com.eduoj.contest.engine;

/**
 * 课程活动访问决策（docs/18 T15）。
 * <p>注：定义为顶层类型而非接口嵌套 record——JDK 21 编译接口内显式 public 的嵌套
 * record 时规范构造器未生成（实测 javap 缺失），跨包访问编译失败。</p>
 *
 * @param courseManager   调用者是否为课程管理者（owner/teacher）
 * @param member          调用者是否为课程成员（含管理者）
 * @param gradesPublished 作业/考试成绩是否已发布（assignment.status == graded）
 */
public record CourseAccessDecision(boolean courseManager, boolean member, boolean gradesPublished) {
}
