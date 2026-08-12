package com.eduoj.problem.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.OffsetDateTime;

/** discussions 表映射(V16, FR-P0222): 社区讨论 */
@Data
@TableName("discussions")
public class DiscussionEntity {

    @TableId(type = IdType.INPUT)
    private String id;

    private Integer problemId;
    private Long authorId;
    private String title;
    private String contentMarkdown;
    private Integer upvoteCount;
    /** 'active' | 'adopted': 是否已被采纳为题解 */
    private String status;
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
