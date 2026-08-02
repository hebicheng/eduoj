package com.eduoj.user.mapper;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.List;
import java.util.Map;

@Mapper
public interface UserStatsMapper {

    @Select("""
            SELECT COUNT(*)
            FROM submissions
            WHERE user_id = #{userId}
              AND COALESCE(rejudge_run_kind, 'submit') = 'submit'
            """)
    Integer countFormalSubmissions(@Param("userId") Long userId);

    @Select("""
            SELECT COUNT(*)
            FROM submissions
            WHERE user_id = #{userId}
              AND verdict = 'AC'
              AND judge_status = 'finished'
              AND COALESCE(rejudge_run_kind, 'submit') = 'submit'
            """)
    Integer countAcceptedFormalSubmissions(@Param("userId") Long userId);

    @Select("""
            SELECT COUNT(*)
            FROM submissions
            WHERE user_id = #{userId}
              AND COALESCE(rejudge_run_kind, 'submit') = 'submit'
              AND submitted_at >= date_trunc('month', now())
            """)
    Integer countCurrentMonthFormalSubmissions(@Param("userId") Long userId);

    @Select("""
            SELECT COUNT(DISTINCT context_id)
            FROM submissions
            WHERE user_id = #{userId}
              AND context_type = 'contest'
              AND context_id IS NOT NULL
              AND COALESCE(rejudge_run_kind, 'submit') = 'submit'
            """)
    Integer countJoinedContests(@Param("userId") Long userId);

    @Select("""
            SELECT COUNT(DISTINCT problem_id)
            FROM submissions
            WHERE user_id = #{userId}
              AND context_type = 'public'
              AND judge_status = 'finished'
              AND COALESCE(rejudge_run_kind, 'submit') = 'submit'
            """)
    Integer countPublicTriedProblems(@Param("userId") Long userId);

    @Select("""
            SELECT COUNT(DISTINCT problem_id)
            FROM submissions
            WHERE user_id = #{userId}
              AND context_type = 'public'
              AND judge_status = 'finished'
              AND verdict = 'AC'
              AND COALESCE(rejudge_run_kind, 'submit') = 'submit'
            """)
    Integer countPublicSolvedProblems(@Param("userId") Long userId);

    @Select("""
            SELECT p.difficulty AS "difficulty",
                   COUNT(*)     AS "count"
            FROM problems p
            JOIN (
                SELECT DISTINCT problem_id
                FROM submissions
                WHERE user_id = #{userId}
                  AND context_type = 'public'
                  AND judge_status = 'finished'
                  AND verdict = 'AC'
                  AND COALESCE(rejudge_run_kind, 'submit') = 'submit'
            ) solved ON solved.problem_id = p.id
            GROUP BY p.difficulty
            """)
    List<Map<String, Object>> selectSolvedByDifficulty(@Param("userId") Long userId);

    @Select("""
            SELECT DATE(submitted_at) AS "activityDate",
                   COUNT(*)           AS "count"
            FROM submissions
            WHERE user_id = #{userId}
              AND COALESCE(rejudge_run_kind, 'submit') = 'submit'
            GROUP BY DATE(submitted_at)
            ORDER BY DATE(submitted_at) ASC
            """)
    List<Map<String, Object>> selectDailyActivity(@Param("userId") Long userId);

    @Select("""
            WITH public_problems AS (
                SELECT id, tags
                FROM problems
                WHERE visibility = 'public'
                  AND status = 'published'
            ),
            solved AS (
                SELECT DISTINCT problem_id
                FROM submissions
                WHERE user_id = #{userId}
                  AND context_type = 'public'
                  AND judge_status = 'finished'
                  AND verdict = 'AC'
                  AND COALESCE(rejudge_run_kind, 'submit') = 'submit'
            )
            SELECT tag_values.tag AS "tag",
                   SUM(CASE WHEN solved.problem_id IS NOT NULL THEN 1 ELSE 0 END) AS "solved",
                   COUNT(*) AS "total"
            FROM public_problems p
            CROSS JOIN LATERAL jsonb_array_elements_text(COALESCE(p.tags, '[]'::jsonb)) AS tag_values(tag)
            LEFT JOIN solved ON solved.problem_id = p.id
            GROUP BY tag_values.tag
            HAVING COUNT(*) > 0
            ORDER BY COUNT(*) DESC, tag_values.tag ASC
            """)
    List<Map<String, Object>> selectTopicMastery(@Param("userId") Long userId);

    @Select("""
            SELECT COUNT(*) + 1
            FROM users
            WHERE status = 'active'
              AND COALESCE(rating, 0) > #{rating}
            """)
    Integer selectRankByRating(@Param("rating") Integer rating);

}
