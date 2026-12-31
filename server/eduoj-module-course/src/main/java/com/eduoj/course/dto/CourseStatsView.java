package com.eduoj.course.dto;

import java.util.List;

/**
 * 课程统计视图（GET /api/courses/{id}/stats）：
 * 作业/考试计数 + 题数 + 我的得分（榜单聚合）+ 班级平均分（教师视角）+ 逐作业得分明细。
 */
public record CourseStatsView(
        int homeworkCount,     // 作业总数
        int examCount,         // 考试总数
        int pendingCount,      // 当前用户的课程待办（含预告、可补交，不含验题身份）
        int closedCount,       // 已关闭
        int gradedCount,       // 已批改（成绩已发布）
        int problemCount,      // 题目总数（课程下全部题单去重）
        Integer myScore,       // 我的平均得分率×100（graded 考试的得分率均值；无 graded 考试为 null）
        int mySolved,          // 我通过的题数
        Integer classAvgScore, // 班级平均分（教师/超管可见；学生为 null）
        long memberCount,      // 成员数
        List<AssignmentScore> assignmentScores) {  // 逐作业/考试得分明细（学生端列表展示）

    /** 单个作业/考试的我的得分（type=homework|exam；未提交的学生得分为 0，仍在列表中） */
    public record AssignmentScore(String assignmentId, String type, int score, int solved) {
    }
}
