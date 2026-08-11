package com.eduoj.course.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.OffsetDateTime;

/** course_covers 表映射（课程封面池：全站共享，上传过的封面任何课程可选） */
@Data
@TableName("course_covers")
public class CourseCoverEntity {

    @TableId(type = IdType.AUTO)
    private Long id;

    /** 封面图 URL（COS course-cover 目录） */
    private String url;

    /** 上传者用户 id */
    private Long uploaderId;

    private OffsetDateTime createdAt;
}
