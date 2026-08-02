package com.eduoj.problem.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.OffsetDateTime;

/** drafts 表映射(V15, FR-P0232): 用户每场景每题一份草稿(语言+代码),不产生提交记录 */
@Data
@TableName("drafts")
public class DraftEntity {

    @TableId(type = IdType.AUTO)
    private Long id;

    private Long userId;
    private Integer problemId;
    private String contextType;
    private String contextId;
    private String language;
    private String code;
    private OffsetDateTime updatedAt;
    private OffsetDateTime createdAt;
}
