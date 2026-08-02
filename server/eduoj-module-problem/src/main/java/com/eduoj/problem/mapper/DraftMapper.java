package com.eduoj.problem.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.eduoj.problem.entity.DraftEntity;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/**
 * 草稿只读/写 mapper(V15, FR-P0232)。
 * 保存用 MyBatis-Plus 先查后写(保持简单);查询用户在某题某场景的草稿。
 */
@Mapper
public interface DraftMapper extends BaseMapper<DraftEntity> {

    /** 查询用户在 problem+context 下的草稿,无则返回 null */
    @Select("""
            SELECT * FROM drafts
            WHERE user_id = #{userId}
              AND problem_id = #{problemId}
              AND context_type = #{contextType}
              AND context_id IS NOT DISTINCT FROM #{contextId}
            LIMIT 1
            """)
    DraftEntity selectByUserProblemContext(@Param("userId") Long userId,
                                           @Param("problemId") Integer problemId,
                                           @Param("contextType") String contextType,
                                           @Param("contextId") String contextId);
}
