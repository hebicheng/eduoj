package com.eduoj.submission.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.eduoj.submission.entity.TestcaseResultEntity;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

import java.util.List;

/**
 * testcase_results 表 CRUD。
 * <p>UPSERT 语义：ON CONFLICT (submission_id, testcase_index) DO UPDATE。
 */
@Mapper
public interface TestcaseResultMapper extends BaseMapper<TestcaseResultEntity> {

    /**
     * 单次 insert-or-update 某 submission 的某个 testcase 结果（PG 唯一键 upsert）。
     */
    @Update("""
            INSERT INTO testcase_results
                (submission_id, testcase_index, verdict, score, time_ms, memory_kb)
            VALUES
                (#{submissionId}, #{index}, #{verdict}, #{score}, #{timeMs}, #{memoryKb})
            ON CONFLICT (submission_id, testcase_index) DO UPDATE
                SET verdict     = EXCLUDED.verdict,
                    score       = EXCLUDED.score,
                    time_ms     = EXCLUDED.time_ms,
                    memory_kb   = EXCLUDED.memory_kb
            """)
    void upsert(@Param("submissionId") String submissionId,
                @Param("index") int index,
                @Param("verdict") String verdict,
                @Param("score") int score,
                @Param("timeMs") int timeMs,
                @Param("memoryKb") int memoryKb);

    @Select("SELECT * FROM testcase_results WHERE submission_id = #{submissionId} ORDER BY testcase_index")
    List<TestcaseResultEntity> selectBySubmission(@Param("submissionId") String submissionId);
}
