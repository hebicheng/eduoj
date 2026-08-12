package com.eduoj.problem.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.OffsetDateTime;

/** comments 表映射(V16): 题解/讨论共用评论,parent_type 区分父级 */
@Data
@TableName("comments")
public class CommentEntity {

    @TableId(type = IdType.INPUT)
    private String id;

    private String parentType;
    private String parentId;
    private Long authorId;
    private String contentMarkdown;
    private OffsetDateTime createdAt;

    /** 联 users 表查出,非本表列(JOIN 查询时填充) */
    @TableField(exist = false)
    private String authorName;
    @TableField(exist = false)
    private String authorAvatarText;
    @TableField(exist = false)
    private String authorAvatarUrl;
}
