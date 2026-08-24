package com.eduoj.contest.collection;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.contest.entity.ContestEntity;
import com.eduoj.contest.mapper.ContestMapper;
import com.eduoj.contest.mapper.PracticeCollectionItemMapper;
import com.eduoj.contest.mapper.PracticeCollectionMapper;
import com.eduoj.contest.practice.PracticeListItemView;
import com.eduoj.contest.practice.PracticeService;
import com.eduoj.favorite.service.FavoriteService;
import com.eduoj.user.entity.UserEntity;
import com.eduoj.user.mapper.UserMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * 练习合集服务（docs/24）。
 *
 * <p>合集是练习的引用容器（"壳"）：不新增判题上下文、不克隆题、不改变练习的任何行为。
 * 练习仍按各自 visibility 独立生效；合集壳的 visibility 只决定合集本身对谁可见。
 * 统计口径全部复用 {@link PracticeService}（题目数/参与人数/进度），只基于"当前用户可见的练习集合"计算。
 * 练习删除后条目软悬挂：查询时按 contests（origin='practice'）过滤，不联动删除。
 */
@Service
@RequiredArgsConstructor
public class PracticeCollectionService {

    public static final String ORIGIN = "practice";

    private final PracticeCollectionMapper collectionMapper;
    private final PracticeCollectionItemMapper itemMapper;
    private final ContestMapper contestMapper;
    private final UserMapper userMapper;
    private final PracticeService practiceService;
    private final FavoriteService favoriteService;

    public record PageResult(List<PracticeCollectionListItemView> items, long total,
                             int pageNo, int pageSize, Map<String, Long> counts) {}

    // ── 列表（docs/24：仅搜索 + 分页；管理端 owner=mine / 超管 scope=manage） ──

    public PageResult list(Long userId, boolean canManageAll, String owner, String scope,
                           String keyword, Integer pageNo, Integer pageSize) {
        boolean manageScope = scope != null && "manage".equalsIgnoreCase(scope.trim());
        boolean mineOwner = "mine".equals(owner);
        LambdaQueryWrapper<PracticeCollectionEntity> query = scoped(userId, canManageAll, manageScope, mineOwner, null);
        if (keyword != null && !keyword.isBlank()) {
            String k = keyword.trim();
            query.and(w -> w.like(PracticeCollectionEntity::getName, k)
                    .or().like(PracticeCollectionEntity::getBrief, k));
        }
        Long total = collectionMapper.selectCount(query);
        query.orderByDesc(PracticeCollectionEntity::getCreatedAt);
        int page = safePage(pageNo);
        int size = safeSize(pageSize);
        query.last("LIMIT " + size + " OFFSET " + ((long) (page - 1) * size));
        List<PracticeCollectionEntity> entities = collectionMapper.selectList(query);
        List<PracticeCollectionListItemView> items = toListItems(entities, userId, canManageAll);
        Map<String, Long> counts = counts(userId, canManageAll, manageScope, mineOwner);
        return new PageResult(items, total, page, size, counts);
    }

    private Map<String, Long> counts(Long userId, boolean canManageAll, boolean manageScope, boolean mineOwner) {
        Map<String, Long> out = new LinkedHashMap<>();
        out.put("all", collectionMapper.selectCount(scoped(userId, canManageAll, manageScope, mineOwner, null)));
        out.put("public", collectionMapper.selectCount(scoped(userId, canManageAll, manageScope, mineOwner, "public")));
        out.put("private", collectionMapper.selectCount(scoped(userId, canManageAll, manageScope, mineOwner, "private")));
        return out;
    }

    /** 列表/统计统一范围：非 archived；管理端限自己（超管 scope=manage 全站），用户端仅 public。 */
    private LambdaQueryWrapper<PracticeCollectionEntity> scoped(Long userId, boolean canManageAll,
                                                                boolean manageScope, boolean mineOwner, String visibility) {
        LambdaQueryWrapper<PracticeCollectionEntity> w = Wrappers.lambdaQuery(PracticeCollectionEntity.class)
                .ne(PracticeCollectionEntity::getStatus, "archived");
        if (manageScope || mineOwner) {
            if (userId == null) throw ApiException.unauthorized();
            if (mineOwner || !canManageAll) {
                w.eq(PracticeCollectionEntity::getOwnerId, userId);
            }
        } else {
            w.eq(PracticeCollectionEntity::getVisibility, "public");
        }
        if (visibility != null) {
            w.eq(PracticeCollectionEntity::getVisibility, visibility);
        }
        return w;
    }

    private List<PracticeCollectionListItemView> toListItems(List<PracticeCollectionEntity> collections,
                                                             Long userId, boolean canManageAll) {
        if (collections.isEmpty()) return List.of();
        List<Long> collectionIds = collections.stream().map(PracticeCollectionEntity::getId).toList();
        // 条目按 sort_order 有序取
        Map<Long, List<String>> pidsByCollection = itemMapper.selectList(Wrappers.lambdaQuery(PracticeCollectionItemEntity.class)
                        .in(PracticeCollectionItemEntity::getCollectionId, collectionIds)
                        .orderByAsc(PracticeCollectionItemEntity::getSortOrder)
                        .orderByAsc(PracticeCollectionItemEntity::getId))
                .stream().filter(i -> i.getCollectionId() != null && i.getPracticeId() != null)
                .collect(Collectors.groupingBy(PracticeCollectionItemEntity::getCollectionId,
                        Collectors.mapping(PracticeCollectionItemEntity::getPracticeId, Collectors.toList())));
        // 有效练习（软悬挂过滤）+ 当前用户可见过滤（壳语义）
        Set<String> allPids = pidsByCollection.values().stream().flatMap(List::stream).collect(Collectors.toSet());
        List<String> visibleIds = allPids.isEmpty() ? List.of()
                : contestMapper.selectList(Wrappers.lambdaQuery(ContestEntity.class)
                                .eq(ContestEntity::getOrigin, ORIGIN)
                                .in(ContestEntity::getId, allPids))
                        .stream().filter(e -> isPracticeVisible(userId, canManageAll, e))
                        .map(ContestEntity::getId).toList();
        Map<String, PracticeListItemView> practiceViews = visibleIds.isEmpty() ? Map.of()
                : practiceService.listByIds(userId, canManageAll, visibleIds).stream()
                        .collect(Collectors.toMap(PracticeListItemView::getId, Function.identity()));
        Set<Long> ownerIds = collections.stream().map(PracticeCollectionEntity::getOwnerId).filter(Objects::nonNull).collect(Collectors.toSet());
        Map<Long, String> ownerNames = ownerIds.isEmpty() ? Map.of()
                : userMapper.selectBatchIds(ownerIds).stream()
                        .collect(Collectors.toMap(UserEntity::getId, this::displayName, (a, b) -> a));
        Set<String> favorited = userId == null ? Set.of()
                : favoriteService.favoritedIds(userId, "practice_collection",
                        collections.stream().map(c -> String.valueOf(c.getId())).toList());
        return collections.stream().map(c -> {
            List<PracticeListItemView> practices = pidsByCollection.getOrDefault(c.getId(), List.of()).stream()
                    .map(practiceViews::get).filter(Objects::nonNull).toList();
            return toItemView(c, practices,
                    c.getOwnerId() == null ? null : ownerNames.get(c.getOwnerId()),
                    canManage(userId, canManageAll, c),
                    userId != null && favorited.contains(String.valueOf(c.getId())));
        }).toList();
    }

    // ── 详情 ──

    public PracticeCollectionView get(Long userId, boolean canManageAll, String id) {
        PracticeCollectionEntity c = mustCollection(id);
        boolean canView = canManage(userId, canManageAll, c)
                || ("public".equals(c.getVisibility()) && !"archived".equals(c.getStatus()));
        if (!canView) throw ApiException.notFound("合集不存在");
        List<PracticeListItemView> practices = visiblePractices(userId, canManageAll, practiceIdsOf(c.getId()));
        String ownerName = c.getOwnerId() == null ? null : displayName(userMapper.selectById(c.getOwnerId()));
        boolean favorited = userId != null && favoriteService.isFavorite(userId, "practice_collection", String.valueOf(c.getId()));
        PracticeCollectionListItemView base = toItemView(c, practices, ownerName, canManage(userId, canManageAll, c), favorited);
        return PracticeCollectionView.builder()
                .id(base.getId())
                .name(base.getName())
                .brief(base.getBrief())
                .description(c.getDescription())
                .coverUrl(base.getCoverUrl())
                .visibility(base.getVisibility())
                .status(base.getStatus())
                .practiceCount(base.getPracticeCount())
                .problemCount(base.getProblemCount())
                .participants(base.getParticipants())
                .solved(base.getSolved())
                .total(base.getTotal())
                .canManage(base.getCanManage())
                .favorited(base.getFavorited())
                .ownerName(base.getOwnerName())
                .createdAt(base.getCreatedAt())
                .practices(practices)
                .build();
    }

    /** 我的完成度（详情已含，独立端点供详情页轮询刷新，避免整页重拉） */
    public Map<String, Object> progress(Long userId, boolean canManageAll, String id) {
        PracticeCollectionEntity c = mustCollection(id);
        boolean canView = canManage(userId, canManageAll, c)
                || ("public".equals(c.getVisibility()) && !"archived".equals(c.getStatus()));
        if (!canView) throw ApiException.notFound("合集不存在");
        if (userId == null) throw ApiException.unauthorized();
        List<PracticeListItemView> practices = visiblePractices(userId, canManageAll, practiceIdsOf(c.getId()));
        int solved = practices.stream().mapToInt(p -> nz(p.getSolved())).sum();
        int total = practices.stream().mapToInt(p -> nz(p.getTotal())).sum();
        return Map.of("solved", solved, "total", total,
                "percent", total == 0 ? 0 : Math.round(solved * 100f / total));
    }

    /** 全局搜索轻量摘要（docs/24：仅聚合可见练习，避免整页详情开销） */
    public Map<String, Object> searchSummary(Long userId, boolean canManageAll, String id) {
        PracticeCollectionEntity c = mustCollection(id);
        List<PracticeListItemView> practices = visiblePractices(userId, canManageAll, practiceIdsOf(c.getId()));
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", String.valueOf(c.getId()));
        m.put("name", c.getName());
        m.put("brief", c.getBrief());
        m.put("coverUrl", c.getCoverUrl());
        m.put("practiceCount", practices.size());
        m.put("problemCount", practices.stream().mapToInt(p -> nz(p.getProblemCount())).sum());
        return m;
    }

    /** 收藏列表精简视图（docs/24）：按 id 批量取合集卡片（收藏中心复用）。 */
    public List<PracticeCollectionListItemView> listByIds(Long userId, boolean canManageAll, List<String> ids) {
        if (ids == null || ids.isEmpty()) return List.of();
        List<Long> lids = ids.stream()
                .map(id -> { try { return Long.parseLong(id); } catch (NumberFormatException e) { return null; } })
                .filter(Objects::nonNull).toList();
        if (lids.isEmpty()) return List.of();
        List<PracticeCollectionEntity> entities = collectionMapper.selectList(Wrappers.lambdaQuery(PracticeCollectionEntity.class)
                .in(PracticeCollectionEntity::getId, lids));
        return toListItems(entities, userId, canManageAll);
    }

    // ── 创建 / 更新 / 删除 ──

    @Transactional
    public PracticeCollectionView create(Long userId, Map<String, Object> payload) {
        if (userId == null) throw ApiException.unauthorized();
        PracticeCollectionEntity e = new PracticeCollectionEntity();
        e.setOwnerId(userId);
        e.setName(requiredName(payload));
        e.setBrief(str(payload, "brief", ""));
        e.setDescription(str(payload, "description", ""));
        e.setCoverUrl(strOrNull(payload, "coverUrl"));
        e.setVisibility(visibilityOf(payload, "public"));
        e.setStatus(statusOf(payload, "published"));
        collectionMapper.insert(e);
        return get(userId, false, String.valueOf(e.getId()));
    }

    @Transactional
    public PracticeCollectionView update(Long userId, boolean canManageAll, String id, Map<String, Object> patch) {
        PracticeCollectionEntity c = mustCollection(id);
        ensureManage(userId, canManageAll, c);
        if (patch.containsKey("name")) c.setName(requiredName(patch));
        if (patch.containsKey("brief")) c.setBrief(str(patch, "brief", c.getBrief()));
        if (patch.containsKey("description")) c.setDescription(str(patch, "description", c.getDescription()));
        if (patch.containsKey("coverUrl")) c.setCoverUrl(strOrNull(patch, "coverUrl"));
        if (patch.containsKey("visibility")) c.setVisibility(visibilityOf(patch, c.getVisibility()));
        if (patch.containsKey("status")) c.setStatus(statusOf(patch, c.getStatus()));
        collectionMapper.updateById(c);
        return get(userId, canManageAll, id);
    }

    @Transactional
    public void delete(Long userId, boolean canManageAll, String id) {
        PracticeCollectionEntity c = mustCollection(id);
        ensureManage(userId, canManageAll, c);
        // 条目级联删除（外键 ON DELETE CASCADE），不影响其中练习
        collectionMapper.deleteById(c.getId());
    }

    // ── 合集内练习维护（docs/24：添加幂等 / 移除 / 排序） ──

    @Transactional
    public PracticeCollectionView addPractices(Long userId, boolean canManageAll, String id, List<String> practiceIds) {
        PracticeCollectionEntity c = mustCollection(id);
        ensureManage(userId, canManageAll, c);
        List<String> ids = practiceIds == null ? List.of()
                : practiceIds.stream().map(String::valueOf).filter(Objects::nonNull).distinct().toList();
        if (ids.isEmpty()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "请选择要加入的练习");
        long validCount = contestMapper.selectCount(Wrappers.lambdaQuery(ContestEntity.class)
                .eq(ContestEntity::getOrigin, ORIGIN)
                .in(ContestEntity::getId, ids));
        if (validCount != ids.size()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "存在无效的练习");
        Set<String> existing = itemMapper.selectList(Wrappers.lambdaQuery(PracticeCollectionItemEntity.class)
                        .eq(PracticeCollectionItemEntity::getCollectionId, c.getId())
                        .in(PracticeCollectionItemEntity::getPracticeId, ids))
                .stream().map(PracticeCollectionItemEntity::getPracticeId).filter(Objects::nonNull).collect(Collectors.toSet());
        int order = maxSortOrder(c.getId());
        for (String pid : ids) {
            if (existing.contains(pid)) continue;
            PracticeCollectionItemEntity item = new PracticeCollectionItemEntity();
            item.setCollectionId(c.getId());
            item.setPracticeId(pid);
            item.setSortOrder(++order);
            itemMapper.insert(item);
        }
        return get(userId, canManageAll, id);
    }

    @Transactional
    public PracticeCollectionView removePractice(Long userId, boolean canManageAll, String id, String practiceId) {
        PracticeCollectionEntity c = mustCollection(id);
        ensureManage(userId, canManageAll, c);
        itemMapper.delete(Wrappers.lambdaQuery(PracticeCollectionItemEntity.class)
                .eq(PracticeCollectionItemEntity::getCollectionId, c.getId())
                .eq(PracticeCollectionItemEntity::getPracticeId, practiceId));
        return get(userId, canManageAll, id);
    }

    @Transactional
    public PracticeCollectionView reorder(Long userId, boolean canManageAll, String id, List<String> practiceIds) {
        PracticeCollectionEntity c = mustCollection(id);
        ensureManage(userId, canManageAll, c);
        List<String> ids = practiceIds == null ? List.of()
                : practiceIds.stream().map(String::valueOf).filter(Objects::nonNull).distinct().toList();
        if (ids.isEmpty()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "排序列表不能为空");
        List<PracticeCollectionItemEntity> items = itemMapper.selectList(Wrappers.lambdaQuery(PracticeCollectionItemEntity.class)
                .eq(PracticeCollectionItemEntity::getCollectionId, c.getId()));
        Map<String, PracticeCollectionItemEntity> byPid = items.stream()
                .filter(i -> i.getPracticeId() != null)
                .collect(Collectors.toMap(PracticeCollectionItemEntity::getPracticeId, Function.identity()));
        int order = 0;
        for (String pid : ids) {
            PracticeCollectionItemEntity item = byPid.get(pid);
            if (item != null && !Objects.equals(item.getSortOrder(), ++order)) {
                item.setSortOrder(order);
                itemMapper.updateById(item);
            }
        }
        return get(userId, canManageAll, id);
    }

    // ── 内部工具 ──

    /** 合集内练习（按 sort_order 有序）→ 有效 + 当前用户可见过滤 → 练习卡片（口径复用练习列表） */
    private List<PracticeListItemView> visiblePractices(Long userId, boolean canManageAll, List<String> practiceIds) {
        if (practiceIds.isEmpty()) return List.of();
        Set<String> visibleIds = contestMapper.selectList(Wrappers.lambdaQuery(ContestEntity.class)
                        .eq(ContestEntity::getOrigin, ORIGIN)
                        .in(ContestEntity::getId, practiceIds))
                .stream().filter(e -> isPracticeVisible(userId, canManageAll, e))
                .map(ContestEntity::getId).collect(Collectors.toSet());
        // 保持合集编排顺序：IN 查询不保证顺序，以 sort_order 有序的 practiceIds 为基准过滤
        List<String> ordered = practiceIds.stream().filter(visibleIds::contains).toList();
        return practiceService.listByIds(userId, canManageAll, ordered);
    }

    /** 壳语义：练习可见性独立于合集（!private 可见；private 仅创建者/超管可见） */
    private boolean isPracticeVisible(Long userId, boolean canManageAll, ContestEntity practice) {
        if (canManageAll) return true;
        if (!"private".equals(practice.getVisibility())) return true;
        return userId != null && practice.getCreatorId() != null && practice.getCreatorId().equals(userId);
    }

    private List<String> practiceIdsOf(Long collectionId) {
        return itemMapper.selectList(Wrappers.lambdaQuery(PracticeCollectionItemEntity.class)
                        .eq(PracticeCollectionItemEntity::getCollectionId, collectionId)
                        .orderByAsc(PracticeCollectionItemEntity::getSortOrder)
                        .orderByAsc(PracticeCollectionItemEntity::getId))
                .stream().map(PracticeCollectionItemEntity::getPracticeId).filter(Objects::nonNull).toList();
    }

    private int maxSortOrder(Long collectionId) {
        Integer max = itemMapper.selectList(Wrappers.lambdaQuery(PracticeCollectionItemEntity.class)
                        .eq(PracticeCollectionItemEntity::getCollectionId, collectionId))
                .stream().map(PracticeCollectionItemEntity::getSortOrder)
                .filter(Objects::nonNull)
                .max(Integer::compareTo).orElse(0);
        return max;
    }

    private PracticeCollectionListItemView toItemView(PracticeCollectionEntity c, List<PracticeListItemView> practices,
                                                      String ownerName, boolean canManage, boolean favorited) {
        int problemCount = practices.stream().mapToInt(p -> nz(p.getProblemCount())).sum();
        int participants = practices.stream().mapToInt(p -> nz(p.getParticipants())).sum();
        int solved = practices.stream().mapToInt(p -> nz(p.getSolved())).sum();
        int total = practices.stream().mapToInt(p -> nz(p.getTotal())).sum();
        return PracticeCollectionListItemView.builder()
                .id(String.valueOf(c.getId()))
                .name(c.getName())
                .brief(c.getBrief())
                .coverUrl(c.getCoverUrl())
                .visibility(c.getVisibility())
                .status(c.getStatus())
                .practiceCount(practices.size())
                .problemCount(problemCount)
                .participants(participants)
                .solved(solved)
                .total(total)
                .canManage(canManage)
                .favorited(favorited)
                .ownerName(ownerName)
                .createdAt(c.getCreatedAt() == null ? null : c.getCreatedAt().toString())
                .build();
    }

    private boolean canManage(Long userId, boolean canManageAll, PracticeCollectionEntity c) {
        return canManageAll || (userId != null && c.getOwnerId() != null && c.getOwnerId().equals(userId));
    }

    private void ensureManage(Long userId, boolean canManageAll, PracticeCollectionEntity c) {
        if (!canManage(userId, canManageAll, c)) throw ApiException.forbidden("无权管理该合集");
    }

    private PracticeCollectionEntity mustCollection(String id) {
        Long lid;
        try {
            lid = Long.parseLong(id);
        } catch (NumberFormatException ex) {
            throw ApiException.notFound("合集不存在");
        }
        PracticeCollectionEntity c = collectionMapper.selectById(lid);
        if (c == null) throw ApiException.notFound("合集不存在");
        return c;
    }

    private String requiredName(Map<String, Object> payload) {
        String name = str(payload, "name", "");
        if (name == null || name.isBlank()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "合集名称不能为空");
        if (name.length() > 120) throw new ApiException(ErrorCode.VALIDATION_FAILED, "合集名称过长（最多 120 字）");
        return name.trim();
    }

    private String visibilityOf(Map<String, Object> payload, String fallback) {
        String v = str(payload, "visibility", fallback);
        if (v == null) return fallback;
        String lower = v.trim().toLowerCase(Locale.ROOT);
        if (!Set.of("public", "private").contains(lower)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "合集可见性不合法");
        }
        return lower;
    }

    private String statusOf(Map<String, Object> payload, String fallback) {
        String v = str(payload, "status", fallback);
        if (v == null) return fallback;
        String lower = v.trim().toLowerCase(Locale.ROOT);
        if (!Set.of("published", "archived").contains(lower)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "合集状态不合法");
        }
        return lower;
    }

    private String displayName(UserEntity u) {
        if (u == null) return null;
        String real = u.getRealName();
        if (real != null && !real.isBlank()) return real;
        return u.getUsername();
    }

    private static String str(Map<String, Object> m, String key, String fallback) {
        Object v = m.get(key);
        return v == null ? fallback : String.valueOf(v);
    }

    private static String strOrNull(Map<String, Object> m, String key) {
        Object v = m.get(key);
        return v == null ? null : String.valueOf(v);
    }

    private static int nz(Integer v) {
        return v == null ? 0 : v;
    }

    private static int safePage(Integer pageNo) {
        return pageNo == null || pageNo < 1 ? 1 : pageNo;
    }

    private static int safeSize(Integer pageSize) {
        return pageSize == null || pageSize < 1 ? 20 : Math.min(pageSize, 100);
    }
}
