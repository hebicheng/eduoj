package com.eduoj.course.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.eduoj.course.entity.CourseEntity;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

@Mapper
public interface CourseMapper extends BaseMapper<CourseEntity> {

    /** 跨模块只读取 users 表姓名（课程 owner/成员展示用，避免依赖 module-user）；姓名空回退用户名 */
    @Select("SELECT COALESCE(NULLIF(real_name, ''), username) FROM users WHERE id = #{id}")
    String findUserName(@Param("id") Long id);

    /** 跨模块读取 users 表用户名（成员列表 realName 空时兜底展示，避免依赖 module-user） */
    @Select("SELECT username FROM users WHERE id = #{id}")
    String findUsername(@Param("id") Long id);
}
