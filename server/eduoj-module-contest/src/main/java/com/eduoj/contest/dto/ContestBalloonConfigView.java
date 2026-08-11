package com.eduoj.contest.dto;

import java.util.Map;

/** 比赛气球配置（独立接口）：题目颜色映射 + 榜单题头开关。 */
public record ContestBalloonConfigView(
        Map<String, String> colors,
        boolean showOnBoard
) {}
