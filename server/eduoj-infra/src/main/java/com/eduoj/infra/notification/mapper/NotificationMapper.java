package com.eduoj.infra.notification.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.eduoj.infra.notification.entity.NotificationEntity;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

@Mapper
public interface NotificationMapper extends BaseMapper<NotificationEntity> {

    /** 多行批量插入（id 由序列生成，显式列与表 DDL 对齐）；调用方按 ~500 条分批 */
    @Insert("""
            <script>
            INSERT INTO notifications (user_id, type, title, content, link, biz_type, biz_id, actor_id, read_at, created_at)
            VALUES
            <foreach collection="list" item="e" separator=",">
            (#{e.userId}, #{e.type}, #{e.title}, #{e.content}, #{e.link}, #{e.bizType}, #{e.bizId}, #{e.actorId}, #{e.readAt}, #{e.createdAt})
            </foreach>
            </script>
            """)
    int insertBatch(@Param("list") List<NotificationEntity> list);
}
