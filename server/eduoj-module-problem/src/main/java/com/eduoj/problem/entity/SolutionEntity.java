package com.eduoj.problem.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.OffsetDateTime;

/** solutions 表映射(V16, FR-P0221): 唯一官方题解,每题 1 条 */
@Data
@TableName("solutions")
public class SolutionEntity {

    @TableId(type = IdType.INPUT)
    private String id;

    private Integer problemId;
    private Long authorId;
    private String contentMarkdown;
    private String language;
    private OffsetDateTime createdAt;
    private OffsetDateTime updatedAt;

    /** 联 users 表查出,非本表列(JOIN 查询时填充) */
    @TableField(exist = false)
    private String authorName;
    @TableField(exist = false)
    private String authorAvatarText;
    @TableField(exist = false)
    private String authorAvatarUrl;
}
