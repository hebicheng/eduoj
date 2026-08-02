package com.eduoj.contest.entity;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.OffsetDateTime;

@Data
@TableName("contest_clarifications")
public class ContestClarificationEntity {
    @TableId
    private String id;
    private String contestId;
    private Long authorId;
    private String problemLabel;
    private String title;
    private String contentMd;
    private String replyMd;
    private Long replyAuthorId;
    private OffsetDateTime repliedAt;
    private String status;
    private Boolean hidden;
    private OffsetDateTime createdAt;
    private OffsetDateTime updatedAt;
}
