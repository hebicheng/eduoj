package com.eduoj.problem.dto;

/** 标签视图 */
public record TagView(
        Long id,
        String name,
        String status,           // pending | approved | rejected
        Long createdBy,
        String createdByName,    // 创建人姓名（管理列表展示）
        String createdAt,
        Long reviewedBy,
        String reviewedAt) {
}
