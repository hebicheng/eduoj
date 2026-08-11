package com.eduoj.favorite.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.eduoj.favorite.entity.FavoriteEntity;
import com.eduoj.favorite.mapper.FavoriteMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.time.OffsetDateTime;
import java.util.Collection;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

/** 统一收藏：题目/课程/比赛（user_favorites 通用表，幂等） */
@Service
@RequiredArgsConstructor
public class FavoriteService {

    /** 分页结果（项目未启用 MP 分页插件，手动 LIMIT/OFFSET） */
    public record FavoritePage(List<FavoriteEntity> items, long total) {
    }

    private final FavoriteMapper favoriteMapper;

    /** 收藏（幂等：已收藏直接返回） */
    public void favorite(long userId, String type, String targetId) {
        if (isFavorite(userId, type, targetId)) return;
        FavoriteEntity fav = new FavoriteEntity();
        fav.setUserId(userId);
        fav.setTargetType(type);
        fav.setTargetId(targetId);
        fav.setCreatedAt(OffsetDateTime.now());
        favoriteMapper.insert(fav);
    }

    /** 取消收藏（幂等） */
    public void unfavorite(long userId, String type, String targetId) {
        favoriteMapper.delete(new LambdaQueryWrapper<FavoriteEntity>()
                .eq(FavoriteEntity::getUserId, userId)
                .eq(FavoriteEntity::getTargetType, type)
                .eq(FavoriteEntity::getTargetId, targetId));
    }

    public boolean isFavorite(long userId, String type, String targetId) {
        return favoriteMapper.selectCount(new LambdaQueryWrapper<FavoriteEntity>()
                .eq(FavoriteEntity::getUserId, userId)
                .eq(FavoriteEntity::getTargetType, type)
                .eq(FavoriteEntity::getTargetId, targetId)) > 0;
    }

    /** 某类型收藏总数（收藏页 tab 角标，一次接口取三种类型） */
    public long countByType(long userId, String type) {
        return favoriteMapper.selectCount(new LambdaQueryWrapper<FavoriteEntity>()
                .eq(FavoriteEntity::getUserId, userId)
                .eq(FavoriteEntity::getTargetType, type));
    }

    /** 批量查已收藏 id（列表页/详情页显示收藏状态） */
    public Set<String> favoritedIds(long userId, String type, Collection<String> targetIds) {
        if (targetIds == null || targetIds.isEmpty()) return Set.of();
        return favoriteMapper.selectList(new LambdaQueryWrapper<FavoriteEntity>()
                        .eq(FavoriteEntity::getUserId, userId)
                        .eq(FavoriteEntity::getTargetType, type)
                        .in(FavoriteEntity::getTargetId, targetIds)
                        .select(FavoriteEntity::getTargetId))
                .stream()
                .map(FavoriteEntity::getTargetId)
                .collect(Collectors.toSet());
    }

    /** 我的收藏分页（按收藏时间倒序；返回实体，由调用方 join 目标对象） */
    public FavoritePage listPage(long userId, String type, int pageNo, int pageSize) {
        int safePage = Math.max(1, pageNo);
        int safeSize = Math.max(1, Math.min(pageSize, 50));
        LambdaQueryWrapper<FavoriteEntity> base = new LambdaQueryWrapper<FavoriteEntity>()
                .eq(FavoriteEntity::getUserId, userId)
                .eq(FavoriteEntity::getTargetType, type);
        Long total = favoriteMapper.selectCount(base);
        List<FavoriteEntity> items = favoriteMapper.selectList(base
                .orderByDesc(FavoriteEntity::getCreatedAt)
                .last("LIMIT " + safeSize + " OFFSET " + Math.max(0, (safePage - 1) * safeSize)));
        return new FavoritePage(items, total == null ? 0L : total);
    }
}
