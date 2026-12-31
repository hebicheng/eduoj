package com.eduoj.problem.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.eduoj.problem.entity.ProblemEntity;
import org.apache.ibatis.annotations.Mapper;

@Mapper
public interface ProblemMapper extends BaseMapper<ProblemEntity> {
    @org.apache.ibatis.annotations.Select("""
            SELECT origin_problem_id FROM problems
            WHERE origin_problem_id IS NOT NULL AND source_context_type IS NOT NULL
            GROUP BY origin_problem_id HAVING count(*) >= 8
            """)
    java.util.Set<Integer> frequentlyReferencedIds();
}
