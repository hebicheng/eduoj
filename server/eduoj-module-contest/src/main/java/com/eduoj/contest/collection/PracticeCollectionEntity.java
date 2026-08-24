package com.eduoj.contest.collection;

import com.baomidou.mybatisplus.annotation.FieldStrategy;
import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.OffsetDateTime;

/** practice_collections 表映射（练习合集壳，docs/24） */
@Data
@TableName("practice_collections")
public class PracticeCollectionEntity {

    @TableId(type = IdType.AUTO)
    private Long id;

    private String name;
    /** 一句话简介（卡片 meta 展示） */
    private String brief;
    /** 合集详情（Markdown，可选） */
    private String description;
    /** 封面图 URL（复用课程封面池，COS course-cover 目录） */
    @TableField(updateStrategy = FieldStrategy.IGNORED)
    private String coverUrl;
    /** public | private（无口令档，合集是壳） */
    private String visibility;
    /** published | archived */
    private String status;
    /** 创建者（教师/管理员） */
    private Long ownerId;
    private OffsetDateTime createdAt;
    private OffsetDateTime updatedAt;
}
