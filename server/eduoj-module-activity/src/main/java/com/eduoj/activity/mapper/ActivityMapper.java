package com.eduoj.activity.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.eduoj.activity.entity.ActivityEntity;
import org.apache.ibatis.annotations.Mapper;

@Mapper
public interface ActivityMapper extends BaseMapper<ActivityEntity> {
}
