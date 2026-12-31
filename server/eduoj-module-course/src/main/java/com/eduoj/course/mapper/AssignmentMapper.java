package com.eduoj.course.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.eduoj.course.entity.AssignmentEntity;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.time.OffsetDateTime;
import java.util.List;

@Mapper
public interface AssignmentMapper extends BaseMapper<AssignmentEntity> {
    // 个人待办的唯一来源。预告也在待办中，考试交卷后立即移除；作业只有显式关闭/批改或禁止补交才停止。
    @Select("""
            SELECT a.* FROM assignments a
            JOIN courses c ON c.id = a.course_id AND c.status = 'published' AND NOT c.hidden
            JOIN course_members m ON m.course_id = c.id AND m.role = 'student' AND m.user_id = #{uid}
            JOIN contests t ON t.id = a.activity_id AND t.origin = 'course'
                AND t.lifecycle_status <> 'archived' AND t.exam_mode = (a.type = 'exam')
            WHERE a.status = 'published' AND NOT a.hidden
              AND (a.ends_at IS NULL OR a.ends_at > #{now} OR (a.type = 'homework' AND a.allow_late))
              AND (a.type <> 'exam' OR NOT EXISTS (
                  SELECT 1 FROM contest_exam_sessions s WHERE s.contest_id = a.activity_id
                  AND s.user_id = #{uid} AND s.status = 'ended'))
            ORDER BY COALESCE(a.ends_at, a.starts_at) NULLS LAST, a.id
            """)
    List<AssignmentEntity> pendingForStudent(@Param("uid") Long uid, @Param("now") OffsetDateTime now);

    // 工作台只需题数，按已过滤的待办活动批量统计，避免逐项加载题单和提交记录。
    @Select("""
            <script>
            SELECT context_id AS activity_id, count(*)::integer AS total
            FROM context_problems WHERE context_type = 'contest' AND released
            AND context_id IN
            <foreach collection="ids" item="id" open="(" separator="," close=")">#{id}</foreach>
            GROUP BY context_id
            </script>
            """)
    List<ReleasedCount> releasedCounts(@Param("ids") List<String> ids);

    record ReleasedCount(String activityId, int total) {}

    // 公开排名只消费已发布的正式物化成绩，无需伪造一个匿名操作员调用管理门面。
    @Select("""
            SELECT r.user_id, round(100.0 * sum(coalesce((r.cells_json -> p.label ->> 'score')::integer, 0))
                    / nullif(sum(round(coalesce(p.score, 100) *
                        (case when p.weight > 0 then p.weight else 100 end) / 100.0)), 0))::integer AS score
            FROM assignments a
            JOIN courses c ON c.id = a.course_id AND NOT c.hidden AND c.status = 'published'
            JOIN contests t ON t.id = a.activity_id AND t.origin = 'course' AND t.exam_mode
                AND t.lifecycle_status <> 'archived'
            JOIN contest_standing_rows r ON r.contest_id = t.id AND NOT r.virtual
            JOIN course_members m ON m.course_id = c.id AND m.user_id = r.user_id AND m.role = 'student'
            JOIN context_problems p ON p.context_id = t.id AND p.context_type = 'contest' AND p.released
            WHERE a.type = 'exam' AND a.status = 'graded' AND NOT a.hidden
            GROUP BY r.user_id
            ORDER BY score DESC NULLS LAST, r.user_id
            """)
    List<ExamRate> publishedExamRates();

    record ExamRate(Long userId, Integer score) {}
}
