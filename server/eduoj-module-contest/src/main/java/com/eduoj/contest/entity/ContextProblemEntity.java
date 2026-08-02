package com.eduoj.contest.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.OffsetDateTime;

@Data
@TableName("context_problems")
public class ContextProblemEntity {

    private String id;
    private String contextType;
    private String contextId;
    private Integer problemId;
    private String label;
    private String aliasTitle;
    private Boolean released;
    private Integer score;
    private Integer weight;
    private Integer snapshotProblemVersion;
    private Integer snapshotTestcaseVersion;
    private Long createdBy;
    private OffsetDateTime createdAt;
    private OffsetDateTime updatedAt;
}
