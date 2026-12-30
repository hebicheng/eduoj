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
              AND contest_run_kind IS DISTINCT FROM 'admin_test'
            """)
    Integer countFormalSubmissions(@Param("userId") Long userId);

    @Select("""
            SELECT COUNT(*)
            FROM submissions
            WHERE user_id = #{userId}
              AND verdict = 'AC'
              AND judge_status = 'finished'
              AND COALESCE(rejudge_run_kind, 'submit') = 'submit'
              AND contest_run_kind IS DISTINCT FROM 'admin_test'
            """)
    Integer countAcceptedFormalSubmissions(@Param("userId") Long userId);

    @Select("""
            SELECT COUNT(*)
            FROM submissions
            WHERE user_id = #{userId}
              AND COALESCE(rejudge_run_kind, 'submit') = 'submit'
              AND contest_run_kind IS DISTINCT FROM 'admin_test'
              AND submitted_at >= date_trunc('month', now())
            """)
    Integer countCurrentMonthFormalSubmissions(@Param("userId") Long userId);

    @Select("""
            SELECT COUNT(DISTINCT context_id)
            FROM submissions
            WHERE user_id = #{userId}
              AND context_type = 'contest'
              AND EXISTS (SELECT 1 FROM contests c WHERE c.id = submissions.context_id AND c.origin IS NULL)
              AND COALESCE(rejudge_run_kind, 'submit') = 'submit'
              AND contest_run_kind IS DISTINCT FROM 'admin_test'
            """)
    Integer countJoinedContests(@Param("userId") Long userId);

    @Select("""
            SELECT COUNT(DISTINCT problem_id)
            FROM submissions
            WHERE user_id = #{userId}
              AND context_type = 'public'
              AND judge_status = 'finished'
              AND COALESCE(rejudge_run_kind, 'submit') = 'submit'
              AND contest_run_kind IS DISTINCT FROM 'admin_test'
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
              AND contest_run_kind IS DISTINCT FROM 'admin_test'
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
                  AND contest_run_kind IS DISTINCT FROM 'admin_test'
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
              AND contest_run_kind IS DISTINCT FROM 'admin_test'
            GROUP BY DATE(submitted_at)
            ORDER BY DATE(submitted_at) ASC
            """)
    List<Map<String, Object>> selectDailyActivity(@Param("userId") Long userId);

    @Select("""
            WITH public_problems AS (
                SELECT id, tag_ids
                FROM problems
                WHERE kind = 'asset'
                  AND (asset_scope = 'public' OR (asset_scope IS NULL AND visibility = 'public'))
                  AND status = 'published'
            ),
            solved AS (
                SELECT DISTINCT problem_id
                FROM submissions
                WHERE user_id = #{userId}
                  AND judge_status = 'finished'
                  AND verdict = 'AC'
                  AND COALESCE(rejudge_run_kind, 'submit') = 'submit'
                  AND contest_run_kind IS DISTINCT FROM 'admin_test'
            ),
            tag_links AS (
                SELECT p.id   AS "problem_id",
                       t.name AS "tag"
                FROM public_problems p
                CROSS JOIN LATERAL jsonb_array_elements_text(COALESCE(p.tag_ids, '[]'::jsonb)) AS tid(tag_id)
                JOIN tags t ON t.id = tid.tag_id::bigint
                   AND t.status = 'approved'
            )
            SELECT tag_links.tag AS "tag",
                   SUM(CASE WHEN solved.problem_id IS NOT NULL THEN 1 ELSE 0 END) AS "solved",
                   COUNT(*) AS "total"
            FROM tag_links
            LEFT JOIN solved ON solved.problem_id = tag_links.problem_id
            GROUP BY tag_links.tag
            HAVING COUNT(*) > 0
            ORDER BY COUNT(*) DESC, tag_links.tag ASC
            """)
    List<Map<String, Object>> selectTopicMastery(@Param("userId") Long userId);

    @Select("""
            SELECT COUNT(*) + 1
            FROM users
            WHERE status = 'active'
              AND COALESCE(rating, 0) > #{rating}
            """)
    Integer selectRankByRating(@Param("rating") Integer rating);

    // ── 公开口径（查看他人主页用）：仅统计 context_type='public' 的公开刷题提交 ──

    @Select("""
            SELECT COUNT(*)
            FROM submissions
            WHERE user_id = #{userId}
              AND context_type = 'public'
              AND COALESCE(rejudge_run_kind, 'submit') = 'submit'
              AND contest_run_kind IS DISTINCT FROM 'admin_test'
            """)
    Integer countPublicSubmissions(@Param("userId") Long userId);

    @Select("""
            SELECT COUNT(*)
            FROM submissions
            WHERE user_id = #{userId}
              AND context_type = 'public'
              AND verdict = 'AC'
              AND judge_status = 'finished'
              AND COALESCE(rejudge_run_kind, 'submit') = 'submit'
              AND contest_run_kind IS DISTINCT FROM 'admin_test'
            """)
    Integer countPublicAcceptedSubmissions(@Param("userId") Long userId);

    @Select("""
            SELECT COUNT(*)
            FROM submissions
            WHERE user_id = #{userId}
              AND context_type = 'public'
              AND COALESCE(rejudge_run_kind, 'submit') = 'submit'
              AND contest_run_kind IS DISTINCT FROM 'admin_test'
              AND submitted_at >= date_trunc('month', now())
            """)
    Integer countCurrentMonthPublicSubmissions(@Param("userId") Long userId);

    @Select("""
            WITH public_problems AS (
                SELECT id, tag_ids
                FROM problems
                WHERE kind = 'asset'
                  AND (asset_scope = 'public' OR (asset_scope IS NULL AND visibility = 'public'))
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
                  AND contest_run_kind IS DISTINCT FROM 'admin_test'
            ),
            tag_links AS (
                SELECT p.id   AS "problem_id",
                       t.name AS "tag"
                FROM public_problems p
                CROSS JOIN LATERAL jsonb_array_elements_text(COALESCE(p.tag_ids, '[]'::jsonb)) AS tid(tag_id)
                JOIN tags t ON t.id = tid.tag_id::bigint
                   AND t.status = 'approved'
            )
            SELECT tag_links.tag AS "tag",
                   SUM(CASE WHEN solved.problem_id IS NOT NULL THEN 1 ELSE 0 END) AS "solved",
                   COUNT(*) AS "total"
            FROM tag_links
            LEFT JOIN solved ON solved.problem_id = tag_links.problem_id
            GROUP BY tag_links.tag
            HAVING COUNT(*) > 0
            ORDER BY COUNT(*) DESC, tag_links.tag ASC
            """)
    List<Map<String, Object>> selectPublicTopicMastery(@Param("userId") Long userId);

}
