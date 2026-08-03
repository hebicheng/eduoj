package com.eduoj.course.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.OffsetDateTime;

/** course_members 表映射（课程成员：owner | teacher | student） */
@Data
@TableName("course_members")
public class CourseMemberEntity {

    @TableId(type = IdType.AUTO)
    private Long id;

    private Long courseId;
    private Long userId;
    /** owner | teacher | student */
    private String role;
    private OffsetDateTime joinedAt;
}
