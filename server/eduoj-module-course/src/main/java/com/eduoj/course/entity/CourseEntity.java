package com.eduoj.course.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.OffsetDateTime;

/** courses 表映射（课程教学容器壳，docs/04 v2.0） */
@Data
@TableName("courses")
public class CourseEntity {

    @TableId(type = IdType.AUTO)
    private Long id;

    private String name;
    private String description;
    /** 加课码（学生凭码加入） */
    private String joinCode;
    /** draft | published | archived */
    private String status;
    private Long ownerId;
    private OffsetDateTime createdAt;
    private OffsetDateTime updatedAt;
}
