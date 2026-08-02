package com.eduoj.problem.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.eduoj.problem.entity.ProblemEntity;
import org.apache.ibatis.annotations.Mapper;

@Mapper
public interface ProblemMapper extends BaseMapper<ProblemEntity> {
}
