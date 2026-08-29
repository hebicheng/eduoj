package com.eduoj.submission.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.eduoj.submission.entity.SubmissionEntity;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;

@Mapper
public interface SubmissionMapper extends BaseMapper<SubmissionEntity> {

    /**
     * 提交统计聚合（提交中心 summary 用）：在数据库侧完成 total/accepted/today 三个计数，
     * 替代原先「整表 selectList 拉进 JVM 再数」的实现（会连 code/testcase_results 等大字段一起拖回内存）。
     * contextType 为 null 表示不过滤上下文（scope=all）；userId 为 null 表示全站口径。
     */
    @Select("""
            <script>
            SELECT COUNT(*) AS total,
                   COUNT(*) FILTER (WHERE verdict = 'AC') AS accepted,
                   COUNT(*) FILTER (WHERE submitted_at &gt;= #{todayStart}) AS today
            FROM submissions
            WHERE (rejudge_run_kind = 'submit' OR rejudge_run_kind IS NULL)
            <if test="contextType != null">AND context_type = #{contextType}</if>
            <if test="userId != null">AND user_id = #{userId}</if>
            </script>
            """)
    Map<String, Object> selectSummaryCount(@Param("contextType") String contextType,
                                           @Param("userId") Long userId,
                                           @Param("todayStart") OffsetDateTime todayStart);

    /** 提交热力图：按天（UTC+8 日界）聚合提交数，替代整行拉取后内存计数 */
    @Select("""
            SELECT (submitted_at AT TIME ZONE 'Asia/Shanghai')::date AS day, COUNT(*) AS cnt
            FROM submissions
            WHERE user_id = #{userId} AND submitted_at &gt;= #{from}
              AND (rejudge_run_kind = 'submit' OR rejudge_run_kind IS NULL)
            GROUP BY 1
            """)
    List<Map<String, Object>> selectActivityDayCounts(@Param("userId") Long userId,
                                                      @Param("from") OffsetDateTime from);

    /** 题目全量重判预览：verdict 分布聚合 */
    @Select("""
            SELECT verdict, COUNT(*) AS cnt
            FROM submissions
            WHERE problem_id = #{problemId}
            GROUP BY verdict
            """)
    List<Map<String, Object>> selectVerdictDistribution(@Param("problemId") Integer problemId);

    /** 题目全量重判预览：按上下文分组统计（提交数降序） */
    @Select("""
            SELECT context_type AS contextType, context_id AS contextId, COUNT(*) AS cnt
            FROM submissions
            WHERE problem_id = #{problemId}
            GROUP BY context_type, context_id
            ORDER BY cnt DESC
            """)
    List<Map<String, Object>> selectContextGroups(@Param("problemId") Integer problemId);
}
