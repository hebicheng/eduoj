package com.eduoj.submission.mapper;

import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Update;
import org.apache.ibatis.annotations.Select;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.eduoj.submission.entity.JudgeTaskEntity;

/** judge_tasks 表 CRUD（MyBatis-Plus 默认实现，预留自定义 SQL 扩展点） */
public interface JudgeTaskMapper extends BaseMapper<JudgeTaskEntity> {
    @Select("SELECT nextval('judge_target_seq')")
    long nextGeneration();

    @Update("""
            UPDATE judge_tasks SET dispatch_id=#{token}, next_dispatch_at=now()+interval '15 seconds'
            WHERE id=#{id} AND generation=#{generation} AND started_at IS NULL
              AND run_kind IN ('submit','rejudge') AND next_dispatch_at <= now()
            """)
    int claimDispatch(@Param("id") String id, @Param("generation") long generation, @Param("token") String token);

    @Update("""
            UPDATE judge_tasks SET dispatch_id=NULL, dispatch_failures=0, confirmed_at=now(),
                next_dispatch_at=now()+interval '120 seconds'
            WHERE id=#{id} AND dispatch_id=#{token} AND started_at IS NULL
            """)
    int confirmDispatch(@Param("id") String id, @Param("token") String token);

    @Select(value="""
            UPDATE judge_tasks SET dispatch_id=NULL, dispatch_failures=dispatch_failures+1,
                next_dispatch_at=now()+least(300, 2 << least(dispatch_failures,8))*interval '1 second'
            WHERE id=#{id} AND dispatch_id=#{token} AND started_at IS NULL
            RETURNING dispatch_failures
            """, affectData=true)
    Integer deferDispatch(@Param("id") String id, @Param("token") String token);

    @Select("SELECT id FROM judge_tasks WHERE id=#{id} AND generation=#{generation} AND lease_id=#{lease} FOR UPDATE")
    String lockLease(@Param("id") String id, @Param("generation") long generation, @Param("lease") String lease);

    @Select("SELECT id FROM judge_tasks WHERE id=#{id} FOR UPDATE")
    String lockTask(@Param("id") String id);

    @Select("SELECT id FROM submissions WHERE id=#{id} FOR UPDATE")
    String lockSubmission(@Param("id") String id);
}
