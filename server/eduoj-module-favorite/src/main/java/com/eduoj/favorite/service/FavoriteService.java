package com.eduoj.favorite.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.common.security.Capability;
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

    /** 收藏可能已被删除、下架或改为私有。先按当前可见范围过滤，再计数和分页。 */
    private LambdaQueryWrapper<FavoriteEntity> visible(AuthPrincipal me, String type) {
        var query = new LambdaQueryWrapper<FavoriteEntity>()
                .eq(FavoriteEntity::getUserId, me.userId())
                .eq(FavoriteEntity::getTargetType, type);
        switch (type) {
            case "problem" -> query.exists("""
                    SELECT 1 FROM problems p WHERE p.id::text=user_favorites.target_id AND p.kind='asset'
                    AND ({0} OR coalesce(p.owner_id,p.creator_id)={1} OR (p.status='published' AND
                        (p.asset_scope='public' OR (p.asset_scope IS NULL AND p.visibility='public'))))
                    """, me.can(Capability.PROBLEM_MANAGE_ALL), me.userId());
            case "course" -> query.exists("""
                    SELECT 1 FROM courses c WHERE c.id::text=user_favorites.target_id
                    AND ({0} OR (NOT c.hidden AND c.status IN ('published','archived')) OR EXISTS
                        (SELECT 1 FROM course_members m WHERE m.course_id=c.id AND m.user_id={1}
                         AND m.role IN ('owner','teacher')))
                    """, me.can(Capability.COURSE_MANAGE_ALL), me.userId());
            case "contest", "practice" -> {
                boolean practice = type.equals("practice");
                query.exists("SELECT 1 FROM contests c WHERE c.id=user_favorites.target_id AND "
                        + (practice ? "c.origin='practice'" : "c.origin IS NULL")
                        + " AND ({0} OR c.visibility <> 'private' OR c.creator_id={1})",
                        me.can(practice ? Capability.PRACTICE_MANAGE_ALL : Capability.CONTEST_MANAGE_ALL), me.userId());
            }
            case "practice_collection" -> query.exists("""
                    SELECT 1 FROM practice_collections c WHERE c.id::text=user_favorites.target_id
                    AND ({0} OR c.owner_id={1} OR (c.visibility='public' AND c.status <> 'archived'))
                    """, me.can(Capability.PRACTICE_MANAGE_ALL), me.userId());
            default -> throw new IllegalArgumentException("不支持的收藏类型");
        }
        return query;
    }

    public long countByType(AuthPrincipal me, String type) {
        return favoriteMapper.selectCount(visible(me, type));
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
    public FavoritePage listPage(AuthPrincipal me, String type, int pageNo, int pageSize) {
        int safePage = Math.max(1, pageNo);
        int safeSize = Math.max(1, Math.min(pageSize, 50));
        LambdaQueryWrapper<FavoriteEntity> base = visible(me, type);
        Long total = favoriteMapper.selectCount(base);
        List<FavoriteEntity> items = favoriteMapper.selectList(base
                .orderByDesc(FavoriteEntity::getCreatedAt, FavoriteEntity::getId)
                .last("LIMIT " + safeSize + " OFFSET " + ((long) (safePage - 1) * safeSize)));
        return new FavoritePage(items, total == null ? 0L : total);
    }
}
