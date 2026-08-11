package com.eduoj.problem.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.OffsetDateTime;

/** tags 表映射（标签库：全局唯一；pending=待审核 / approved=已通过 / rejected=已驳回） */
@Data
@TableName("tags")
public class TagEntity {

    @TableId(type = IdType.AUTO)
    private Long id;

    /** 标签名（全局唯一，uk_tags_name） */
    private String name;

    /** pending | approved | rejected */
    private String status;

    private Long createdBy;

    private OffsetDateTime createdAt;

    private Long reviewedBy;

    private OffsetDateTime reviewedAt;
}
