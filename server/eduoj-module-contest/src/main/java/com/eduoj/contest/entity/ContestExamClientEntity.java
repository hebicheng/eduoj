package com.eduoj.contest.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.OffsetDateTime;

@Data
@TableName("contest_exam_clients")
public class ContestExamClientEntity {
    private String id;
    private String sessionId;
    private String clientInstanceId;
    private OffsetDateTime firstSeenAt;
    private OffsetDateTime lastSeenAt;
    private String userAgent;
    private String browserName;
    private String osName;
    private String deviceType;
    private String timezone;
    private String language;
    private Integer screenWidth;
    private Integer screenHeight;
    private String latestIpHash;
    private String latestIpPrefix;
    private String latestIpMasked;
    private OffsetDateTime createdAt;
    private OffsetDateTime updatedAt;
}
