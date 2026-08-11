package com.eduoj.problem.dto;

import java.util.List;
import java.util.Map;

/** 标签管理分页结果（counts = 各状态数量，供管理弹框 tab 计数） */
public record TagPageResult(
        List<TagView> items,
        long pageNo,
        long pageSize,
        long total,
        Map<String, Long> counts) {
}
