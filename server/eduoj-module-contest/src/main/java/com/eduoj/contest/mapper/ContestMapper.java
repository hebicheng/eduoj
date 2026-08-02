package com.eduoj.contest.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.eduoj.contest.entity.ContestEntity;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

@Mapper
public interface ContestMapper extends BaseMapper<ContestEntity> {

    @Select("SELECT id FROM contests WHERE id = #{contestId} FOR UPDATE")
    String lockById(@Param("contestId") String contestId);
}
