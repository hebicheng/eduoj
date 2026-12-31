package com.eduoj.problem.mapper;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/**
 * 用户题目状态只读查询（P1 临时方案）。
 *
 * 问题模块不能直接依赖提交模块，但需要读取用户在某题上的提交状态来组装 ProblemSolveEnvelope。
 * 这里只读 submissions 表，不写入；后续阶段 4 建了 user_problem_state 表后，本 mapper 改为查那张表。
 *
 * 模块边界说明：这是跨模块的只读查询，属于"查询例外"——判题结果的所有权在提交模块，
 * 但题目做题页需要展示用户状态，所以允许 problem 模块只读提交表。写操作仍走提交模块。
 */
@Mapper
public interface UserProblemStateMapper {

    /**
     * 查询用户在某一题上的最佳提交记录（用于计算 practiceStatus / bestScore / latestSubmissionId）。
     * 只查终态提交（judge_status='finished'），按 score DESC、submitted_at DESC 取第一条。
     *
     * @return [verdict, score, submissionId]，无提交返回 null
     */
    @Select("""
            SELECT verdict, score, id, submitted_at AS "submittedAt"
            FROM submissions
            WHERE user_id = #{userId}
              AND problem_id = #{problemId}
              AND context_type = 'public'
              AND contest_run_kind IS DISTINCT FROM 'admin_test'
              AND COALESCE(rejudge_run_kind, 'submit') = 'submit'
              AND judge_status = 'finished'
            ORDER BY (verdict = 'AC') DESC, score DESC, submitted_at DESC, id DESC
            LIMIT 1
            """)
    @SuppressWarnings("unchecked")
    java.util.Map<String, Object> selectBestSubmission(@Param("userId") Long userId,
                                                       @Param("problemId") Integer problemId);

    /**
     * 查询用户在某一题上的最新一条提交（不管是否终态）。
     *
     * @return submissionId，无提交返回 null
     */
    @Select("""
            SELECT id
            FROM submissions
            WHERE user_id = #{userId}
              AND problem_id = #{problemId}
              AND context_type = 'public'
            ORDER BY submitted_at DESC
            LIMIT 1
            """)
    String selectLatestSubmissionId(@Param("userId") Long userId,
                                    @Param("problemId") Integer problemId);

    /**
     * 统计用户在某一题上的提交次数（用于 public 版 policy.usedSubmissions）。
     */
    @Select("""
            SELECT COUNT(*)
            FROM submissions
            WHERE user_id = #{userId}
              AND problem_id = #{problemId}
              AND context_type = 'public'
            """)
    int countSubmissions(@Param("userId") Long userId,
                         @Param("problemId") Integer problemId);

    @Select("""
            <script>
            SELECT verdict, score, id, submitted_at AS "submittedAt"
            FROM submissions
            WHERE user_id = #{userId}
              AND problem_id = #{problemId}
              AND context_type = #{contextType}
              <choose>
                <when test="contextId == null">
                  AND context_id IS NULL
                </when>
                <otherwise>
                  AND context_id = #{contextId}
                </otherwise>
              </choose>
              AND judge_status = 'finished'
            ORDER BY (verdict = 'AC') DESC, score DESC, submitted_at DESC, id DESC
            LIMIT 1
            </script>
            """)
    @SuppressWarnings("unchecked")
    java.util.Map<String, Object> selectBestSubmissionInContext(@Param("userId") Long userId,
                                                                @Param("problemId") Integer problemId,
                                                                @Param("contextType") String contextType,
                                                                @Param("contextId") String contextId);

    @Select("""
            <script>
            SELECT verdict, score, id, submitted_at AS "submittedAt"
            FROM submissions
            WHERE user_id = #{userId}
              AND problem_id = #{problemId}
              AND context_type = #{contextType}
              <choose>
                <when test="contextId == null">
                  AND context_id IS NULL
                </when>
                <otherwise>
                  AND context_id = #{contextId}
                </otherwise>
              </choose>
              AND judge_status = 'finished'
              AND submitted_at &lt; #{beforeAt}
            ORDER BY (verdict = 'AC') DESC, score DESC, submitted_at DESC, id DESC
            LIMIT 1
            </script>
            """)
    @SuppressWarnings("unchecked")
    java.util.Map<String, Object> selectBestSubmissionInContextBefore(@Param("userId") Long userId,
                                                                      @Param("problemId") Integer problemId,
                                                                      @Param("contextType") String contextType,
                                                                      @Param("contextId") String contextId,
                                                                      @Param("beforeAt") java.time.OffsetDateTime beforeAt);

    @Select("""
            <script>
            SELECT verdict, score, id, submitted_at AS "submittedAt"
            FROM submissions
            WHERE user_id = #{userId}
              AND problem_id = #{problemId}
              AND context_type = #{contextType}
              <choose>
                <when test="contextId == null">
                  AND context_id IS NULL
                </when>
                <otherwise>
                  AND context_id = #{contextId}
                </otherwise>
              </choose>
              AND judge_status = 'finished'
            ORDER BY submitted_at DESC
            LIMIT 1
            </script>
            """)
    @SuppressWarnings("unchecked")
    java.util.Map<String, Object> selectLastJudgedSubmissionInContext(@Param("userId") Long userId,
                                                                        @Param("problemId") Integer problemId,
                                                                        @Param("contextType") String contextType,
                                                                        @Param("contextId") String contextId);

    @Select("""
            <script>
            SELECT verdict, score, id, submitted_at AS "submittedAt"
            FROM submissions
            WHERE user_id = #{userId}
              AND problem_id = #{problemId}
              AND context_type = #{contextType}
              <choose>
                <when test="contextId == null">
                  AND context_id IS NULL
                </when>
                <otherwise>
                  AND context_id = #{contextId}
                </otherwise>
              </choose>
              AND judge_status = 'finished'
              AND submitted_at &lt; #{beforeAt}
            ORDER BY submitted_at DESC
            LIMIT 1
            </script>
            """)
    @SuppressWarnings("unchecked")
    java.util.Map<String, Object> selectLastJudgedSubmissionInContextBefore(@Param("userId") Long userId,
                                                                              @Param("problemId") Integer problemId,
                                                                              @Param("contextType") String contextType,
                                                                              @Param("contextId") String contextId,
                                                                              @Param("beforeAt") java.time.OffsetDateTime beforeAt);

    @Select("""
            <script>
            SELECT COUNT(*)
            FROM submissions
            WHERE user_id = #{userId}
              AND problem_id = #{problemId}
              AND context_type = #{contextType}
              <choose>
                <when test="contextId == null">
                  AND context_id IS NULL
                </when>
                <otherwise>
                  AND context_id = #{contextId}
                </otherwise>
              </choose>
              AND submitted_at >= #{fromAt}
            </script>
            """)
    int countSubmissionsInContextFrom(@Param("userId") Long userId,
                                      @Param("problemId") Integer problemId,
                                      @Param("contextType") String contextType,
                                      @Param("contextId") String contextId,
                                      @Param("fromAt") java.time.OffsetDateTime fromAt);

    @Select("""
            <script>
            SELECT id
            FROM submissions
            WHERE user_id = #{userId}
              AND problem_id = #{problemId}
              AND context_type = #{contextType}
              <choose>
                <when test="contextId == null">
                  AND context_id IS NULL
                </when>
                <otherwise>
                  AND context_id = #{contextId}
                </otherwise>
              </choose>
            ORDER BY submitted_at DESC
            LIMIT 1
            </script>
            """)
    String selectLatestSubmissionIdInContext(@Param("userId") Long userId,
                                             @Param("problemId") Integer problemId,
                                             @Param("contextType") String contextType,
                                             @Param("contextId") String contextId);

    /** 受理和做题页共用。只合并同一课程活动的两种入口，保留尝试次数中的排队提交。 */
    String COUNT_CONTEXT_SUBMISSIONS = """
            SELECT COUNT(*) FROM submissions s
            WHERE s.user_id = #{userId} AND s.problem_id = #{problemId}
              AND s.contest_run_kind IS DISTINCT FROM 'admin_test'
              AND ((s.context_type = #{contextType} AND s.context_id IS NOT DISTINCT FROM #{contextId})
                   OR EXISTS (
                       SELECT 1 FROM assignments a JOIN contests c ON c.id = a.activity_id AND c.origin = 'course'
                       WHERE (#{contextType} = 'contest' AND a.activity_id = #{contextId}
                              AND s.context_type = a.type AND s.context_id = a.id::text)
                          OR (#{contextType} = a.type AND a.id::text = #{contextId}
                              AND s.context_type = 'contest' AND s.context_id = a.activity_id)
                   ))
            """;

    @Select(COUNT_CONTEXT_SUBMISSIONS)
    int countSubmissionsInContext(@Param("userId") Long userId,
                                  @Param("problemId") Integer problemId,
                                  @Param("contextType") String contextType,
                                  @Param("contextId") String contextId);

    /**
     * 批量查询用户在若干题上的个人状态（列表页一次性聚合，避免 N+1）。
     * 返回每道题：solved=是否有 AC 提交，tried=是否有任何终态提交（行存在即尝试过）。
     */
    @Select("""
            <script>
            SELECT problem_id                   AS "problemId",
                   MAX(CASE WHEN verdict = 'AC' THEN 1 ELSE 0 END) AS "solved"
            FROM submissions
            WHERE user_id = #{userId}
              AND context_type = 'public'
              AND contest_run_kind IS DISTINCT FROM 'admin_test'
              AND COALESCE(rejudge_run_kind, 'submit') = 'submit'
              AND judge_status = 'finished'
              AND problem_id IN
                <foreach item='id' collection='problemIds' open='(' separator=',' close=')'>
                  #{id}
                </foreach>
            GROUP BY problem_id
            </script>
            """)
    java.util.List<java.util.Map<String, Object>> selectUserStates(@Param("userId") Long userId,
                                                                    @Param("problemIds") java.util.List<Integer> problemIds);

    /**
     * 查询用户每日提交次数（连续打卡口径）。
     * 与工作台 submissionActivity 保持一致：按东八区截断日期、统计全部上下文、排除重判行，
     * 避免 DATE(submitted_at) 走 DB 会话时区（UTC）导致凌晨提交归到前一天。
     */
    @Select("""
            SELECT DATE(submitted_at AT TIME ZONE 'Asia/Shanghai') AS "submissionDate",
                   COUNT(*)                                       AS "count"
            FROM submissions
            WHERE user_id = #{userId}
              AND (rejudge_run_kind = 'submit' OR rejudge_run_kind IS NULL)
              AND contest_run_kind IS DISTINCT FROM 'admin_test'
            GROUP BY DATE(submitted_at AT TIME ZONE 'Asia/Shanghai')
            ORDER BY 1 ASC
            """)
    java.util.List<java.util.Map<String, Object>> selectDailySubmissionCounts(@Param("userId") Long userId);

    @Select("""
            SELECT DISTINCT problem_id FROM submissions
            WHERE user_id = #{userId} AND context_type = 'public' AND judge_status = 'finished'
              AND verdict = 'AC' AND COALESCE(rejudge_run_kind, 'submit') = 'submit'
              AND contest_run_kind IS DISTINCT FROM 'admin_test'
            """)
    java.util.Set<Integer> publicSolvedIds(@Param("userId") Long userId);
}
