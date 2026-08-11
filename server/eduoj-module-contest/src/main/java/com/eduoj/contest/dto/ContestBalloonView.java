package com.eduoj.contest.dto;

import lombok.Builder;

/** 发气球列表条目（ACM 赛制，管理员/拥有者可见）。 */
@Builder
public record ContestBalloonView(
        Long id,                 // contest_balloon_deliveries 主键（确认/撤回时定位）
        Long userId,
        String username,
        String realName,
        String avatarUrl,        // 用户头像图片 URL；无头像为 null（前端回退文字头像）
        String problemId,        // 形如 "P123"
        String problemLabel,     // A / B / C ...
        String color,            // 气球颜色 hex；未配置为 null
        boolean firstBlood,      // 是否全场一血
        boolean confirmed,       // 是否已确认（发气球）
        Long confirmedBy,
        String confirmedAt,
        String submittedAt       // 首次 AC 提交时间
) {}
