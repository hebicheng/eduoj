package com.eduoj.contest.entity;

import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.OffsetDateTime;

@Data
@TableName("contest_exam_sessions")
public class ContestExamSessionEntity {
    private String id;
    private String contestId;
    private Long userId;
    private String status;
    private OffsetDateTime enteredAt;
    private OffsetDateTime lastSeenAt;
    private Integer currentProblemId;
    private OffsetDateTime endedAt;
    private OffsetDateTime createdAt;
    private OffsetDateTime updatedAt;
}
