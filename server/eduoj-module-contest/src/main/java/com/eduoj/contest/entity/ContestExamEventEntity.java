package com.eduoj.contest.entity;

import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableName;
import com.baomidou.mybatisplus.extension.handlers.JacksonTypeHandler;
import lombok.Data;

import java.time.OffsetDateTime;
import java.util.Map;

@Data
@TableName(value = "contest_exam_events", autoResultMap = true)
public class ContestExamEventEntity {
    private String id;
    private String sessionId;
    private String contestId;
    private Long userId;
    private String eventType;
    private Integer problemId;
    private OffsetDateTime clientTime;
    private OffsetDateTime receivedAt;
    @TableField(typeHandler = JacksonTypeHandler.class)
    private Map<String, Object> detailJson;
    private String clientEventId;
}
