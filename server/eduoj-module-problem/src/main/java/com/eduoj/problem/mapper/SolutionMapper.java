package com.eduoj.problem.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.eduoj.problem.entity.SolutionEntity;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/** solutions 表 mapper(V16, FR-P0221) */
@Mapper
public interface SolutionMapper extends BaseMapper<SolutionEntity> {

    /** 联 users 表拿作者名+头像,跨模块只读查询例外 */
    @Select("""
            SELECT s.id, s.problem_id, s.author_id, s.content_markdown, s.language, s.created_at, s.updated_at,
                   COALESCE(NULLIF(u.real_name, ''), u.username) AS author_name,
                   u.avatar_text AS author_avatar_text, u.avatar_url AS author_avatar_url
            FROM solutions s
            LEFT JOIN users u ON u.id = s.author_id
            WHERE s.problem_id = #{problemId}
            LIMIT 1
            """)
    SolutionEntity selectByProblemWithAuthor(@Param("problemId") Integer problemId);
}
