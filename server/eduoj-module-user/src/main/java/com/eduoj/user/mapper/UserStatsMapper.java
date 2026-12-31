package com.eduoj.user.mapper;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.List;
import java.util.Map;

@Mapper
public interface UserStatsMapper {

    // 强封榜后本人也看不到的新结果不应通过累计 AC 数推断。活动编号与任务编号按类型配对。
    String RESULT_VISIBLE = """
            (submissions.context_type NOT IN ('contest','exam','homework')
             OR submissions.contest_run_kind = 'virtual'
             OR NOT EXISTS (
                SELECT 1 FROM contests c
                LEFT JOIN contest_standing_meta m ON m.contest_id = c.id
                WHERE c.id = CASE WHEN submissions.context_type = 'contest' THEN submissions.context_id
                        ELSE (SELECT a.activity_id FROM assignments a WHERE a.id::text = submissions.context_id
                              AND a.type = submissions.context_type) END
                  AND coalesce(c.competitive_config #>> '{freeze,active}', c.frozen::text) = 'true'
                  AND c.competitive_config #>> '{freeze,hideOwnResult}' = 'true'
                  AND (m.frozen IS NOT TRUE OR m.freeze_at IS NULL OR submissions.submitted_at >= m.freeze_at)
             ))
            """;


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
            AND
            """ + RESULT_VISIBLE)
    Integer countAcceptedFormalSubmissions(@Param("userId") Long userId);

    @Select("""
            SELECT COUNT(*)
            FROM submissions
            WHERE user_id = #{userId}
              AND COALESCE(rejudge_run_kind, 'submit') = 'submit'
              AND contest_run_kind IS DISTINCT FROM 'admin_test'
              AND submitted_at >= (date_trunc('month', now() AT TIME ZONE 'Asia/Shanghai') AT TIME ZONE 'Asia/Shanghai')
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
            SELECT DATE(submitted_at AT TIME ZONE 'Asia/Shanghai') AS "activityDate",
                   COUNT(*)           AS "count"
            FROM submissions
            WHERE user_id = #{userId}
              AND COALESCE(rejudge_run_kind, 'submit') = 'submit'
              AND contest_run_kind IS DISTINCT FROM 'admin_test'
            GROUP BY DATE(submitted_at AT TIME ZONE 'Asia/Shanghai')
            ORDER BY DATE(submitted_at AT TIME ZONE 'Asia/Shanghai') ASC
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
                  AND
            """ + RESULT_VISIBLE + """
            ),
            tag_links AS (
                SELECT DISTINCT p.id   AS "problem_id",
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
            SELECT CASE WHEN EXISTS (SELECT 1 FROM users WHERE id = #{uid}
                         AND status = 'active' AND roles @> '["USER"]'::jsonb)
                   THEN COUNT(*) + 1 ELSE 0 END
            FROM users
            WHERE status = 'active' AND roles @> '["USER"]'::jsonb
              AND (rating > #{rating} OR (rating = #{rating} AND id < #{uid}))
            """)
    Integer selectRankByRating(@Param("uid") Long uid, @Param("rating") Integer rating);

    /** 公开题首次 AC 时间决定新增题数。一道题在同一用户下只贡献一次。 */
    @Select("""
            <script>
            WITH first_ac AS (
                SELECT user_id, problem_id, min(submitted_at) AS first_at
                FROM submissions
                WHERE context_type = 'public' AND judge_status = 'finished' AND verdict = 'AC'
                  AND COALESCE(rejudge_run_kind, 'submit') = 'submit'
                  AND contest_run_kind IS DISTINCT FROM 'admin_test'
                <if test="ids != null">
                  AND user_id IN
                  <foreach item="id" collection="ids" open="(" separator="," close=")">#{id}</foreach>
                </if>
                GROUP BY user_id, problem_id
            )
            SELECT user_id, count(*)::int AS solved,
                   (count(*) FILTER (WHERE first_at >= #{since}))::int AS gained
            FROM first_ac GROUP BY user_id
            </script>
            """)
    List<PublicSolves> publicSolves(@Param("ids") List<Long> ids,
                                    @Param("since") java.time.OffsetDateTime since);

    record PublicSolves(Long userId, int solved, int gained) {}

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
              AND submitted_at >= (date_trunc('month', now() AT TIME ZONE 'Asia/Shanghai') AT TIME ZONE 'Asia/Shanghai')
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
                SELECT DISTINCT p.id   AS "problem_id",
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
