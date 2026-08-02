package com.eduoj.contest.dto;

import java.time.OffsetDateTime;

public record ContestSubmissionListItemView(
        String id,
        String userId,
        String userName,
        String userAvatar,
        String problemId,
        String problemLabel,
        String problemTitle,
        String problemDifficulty,
        String language,
        String verdict,
        Integer score,
        Integer timeMs,
        Integer memoryKb,
        OffsetDateTime submittedAt,
        String judgeStatus,
        OffsetDateTime judgedAt
) {}
