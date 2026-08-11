package com.eduoj.infra.notification.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.eduoj.infra.notification.entity.AnnouncementEntity;
import org.apache.ibatis.annotations.Mapper;

@Mapper
public interface AnnouncementMapper extends BaseMapper<AnnouncementEntity> {
}
