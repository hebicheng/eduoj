package com.eduoj.infra.audit.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.eduoj.infra.audit.entity.AuditLogEntity;
import org.apache.ibatis.annotations.Mapper;

@Mapper
public interface AuditLogMapper extends BaseMapper<AuditLogEntity> {
}
