package com.eduoj.infra.system.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.eduoj.infra.system.entity.SystemConfigEntity;
import org.apache.ibatis.annotations.Mapper;

@Mapper
public interface SystemConfigMapper extends BaseMapper<SystemConfigEntity> {
}
