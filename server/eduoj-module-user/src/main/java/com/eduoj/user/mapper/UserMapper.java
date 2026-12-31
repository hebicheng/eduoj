package com.eduoj.user.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.eduoj.user.entity.UserEntity;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;

@Mapper
public interface UserMapper extends BaseMapper<UserEntity> {

    /** 各主角色人数（roles 数组首元素），供管理端角色 Tab 计数 */
    @Select("""
            SELECT roles ->> 0 AS "role", COUNT(*) AS "count"
            FROM users
            GROUP BY roles ->> 0
            """)
    List<Map<String, Object>> countByPrimaryRole();

    /** 某时间点之后注册的人数（页头"今日新增"） */
    @Select("SELECT COUNT(*) FROM users WHERE registered_at >= #{since}")
    Long countRegisteredSince(@Param("since") OffsetDateTime since);

    /** 待审核用户数（页头"待审核"） */
    @Select("SELECT COUNT(*) FROM users WHERE status = 'pending'")
    Long countPending();
}
