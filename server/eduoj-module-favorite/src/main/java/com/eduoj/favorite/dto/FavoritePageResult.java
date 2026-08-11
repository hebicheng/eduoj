package com.eduoj.favorite.dto;

import java.util.List;

/** 我的收藏分页结果（items 为目标对象视图：ProblemView/ContestView/CourseView，顺序=收藏时间倒序） */
public record FavoritePageResult(List<?> items, long total, int pageNo, int pageSize) {
}
