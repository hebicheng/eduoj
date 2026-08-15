package com.eduoj.course.entity;

import com.baomidou.mybatisplus.annotation.FieldStrategy;
import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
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
    /** 课程简介（简短，用于卡片/侧边信息展示） */
    private String brief;
    private String description;
    /** 加课码（private 课程凭码加入，等价比赛口令） */
    private String joinCode;
    /** public 直接加入 | private 凭加课码加入（对齐比赛两档） */
    private String visibility;
    /** draft | published | archived */
    private String status;
    /** 课程封面图 URL（COS course-cover 目录；可复用封面池中其他封面上传记录） */
    @TableField(updateStrategy = FieldStrategy.IGNORED)
    private String coverUrl;
    /** 对学生隐藏（hidden=true 时学生端列表/详情不可见，管理端仍可见；与 archived 只读可见独立） */
    private Boolean hidden;
    private Long ownerId;
    private OffsetDateTime createdAt;
    private OffsetDateTime updatedAt;
}
