package com.eduoj.problem.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.eduoj.common.error.ApiException;
import com.eduoj.problem.dto.TagPageResult;
import com.eduoj.problem.dto.TagView;
import com.eduoj.problem.entity.TagEntity;
import com.eduoj.problem.mapper.TagMapper;
import com.eduoj.user.entity.UserEntity;
import com.eduoj.user.mapper.UserMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * 标签库服务：
 * - 候选联想：仅 approved
 * - 题目保存联动：新标签（库中无此名）自动入库 pending，等待审核
 * - 严格语义：rejected 标签在题目上不展示（保存时剔除、展示按 approved 过滤）
 * - 超管管理：分页 / 审核（approve|reject）/ 删除
 */
@Service
@RequiredArgsConstructor
public class TagService {

    public static final String STATUS_PENDING = "pending";
    public static final String STATUS_APPROVED = "approved";
    public static final String STATUS_REJECTED = "rejected";

    private final TagMapper tagMapper;
    private final UserMapper userMapper;
    private final com.eduoj.infra.notification.service.NotificationService notificationService;

    // ── 候选联想（编辑题目用，仅 approved） ──

    /** 全量标签名→状态 map（登录即可；TagInput 回显区分 pending/rejected 样式） */
    public Map<String, String> statuses() {
        return tagMapper.selectList(new LambdaQueryWrapper<TagEntity>())
                .stream()
                .collect(Collectors.toMap(TagEntity::getName, TagEntity::getStatus, (a, b) -> a));
    }

    public List<TagView> candidates(String keyword) {
        LambdaQueryWrapper<TagEntity> w = new LambdaQueryWrapper<>();
        w.eq(TagEntity::getStatus, STATUS_APPROVED);
        if (keyword != null && !keyword.isBlank()) {
            w.like(TagEntity::getName, keyword.trim());
        }
        w.orderByAsc(TagEntity::getName).last("LIMIT 20");
        return tagMapper.selectList(w).stream().map(t -> toView(t, null)).toList();
    }

    // ── 题目保存联动 ──

    /**
     * 题目保存时把标签名数组映射为标签 id 数组：
     * - 库中已有同名标签：直接用其 id
     * - 新名字：自动入库（pending）后取新 id
     * - rejected 标签：剔除（题目不关联）
     * 题目存 id（tag_ids）→ 重命名后展示自动跟随新名，审核状态按 id 稳定可查。
     */
    @Transactional
    public List<Long> syncProblemTags(Long userId, List<String> names) {
        if (names == null || names.isEmpty()) return List.of();
        Map<String, TagEntity> byName = tagMapper.selectList(new LambdaQueryWrapper<TagEntity>()
                        .in(TagEntity::getName, names))
                .stream().collect(Collectors.toMap(TagEntity::getName, t -> t, (a, b) -> a));
        List<Long> ids = new java.util.ArrayList<>();
        int newCreated = 0;
        for (String raw : names) {
            String t = raw == null ? null : raw.trim();
            if (t == null || t.isEmpty()) continue;
            TagEntity e = byName.get(t);
            if (e == null) {
                e = new TagEntity();
                e.setName(t);
                e.setStatus(STATUS_PENDING);
                e.setCreatedBy(userId);
                e.setCreatedAt(OffsetDateTime.now());
                try {
                    tagMapper.insert(e);
                    newCreated++;
                } catch (Exception ignored) {
                    // 并发唯一冲突：重查
                    e = tagMapper.selectOne(new LambdaQueryWrapper<TagEntity>().eq(TagEntity::getName, t).last("LIMIT 1"));
                    if (e == null) continue;
                }
                byName.put(t, e);
            }
            if (STATUS_REJECTED.equals(e.getStatus())) continue; // 驳回的不关联
            ids.add(e.getId());
        }
        // 新标签待审核通知超管（聚合一条；best-effort 不阻断题目保存）
        if (newCreated > 0) {
            try {
                List<Long> superIds = userMapper.selectList(new LambdaQueryWrapper<UserEntity>()
                                .apply("roles::text LIKE '%SUPER%'"))
                        .stream().map(UserEntity::getId).toList();
                String sample = names.stream().filter(java.util.Objects::nonNull).limit(5).collect(Collectors.joining("、"));
                notificationService.notifyMany(superIds, "audit",
                        newCreated + " 个新标签待审核",
                        "题目保存新增了 " + newCreated + " 个标签（" + sample + (names.size() > 5 ? " 等" : "") + "），等待审核。",
                        "/super/problems", "tag", null, userId);
            } catch (Exception ignored) {
            }
        }
        return ids.stream().distinct().toList();
    }

    /** 种子数据用：标签名 → id（新名字直接 approved，立即对外展示） */
    @Transactional
    public List<Long> seedTagIds(List<String> names) {
        if (names == null || names.isEmpty()) return List.of();
        List<String> normalized = names.stream().map(String::trim).filter(s -> !s.isEmpty()).toList();
        if (normalized.isEmpty()) return List.of();
        Map<String, TagEntity> byName = tagMapper.selectList(new LambdaQueryWrapper<TagEntity>()
                        .in(TagEntity::getName, normalized))
                .stream().collect(Collectors.toMap(TagEntity::getName, t -> t, (a, b) -> a));
        List<Long> ids = new java.util.ArrayList<>();
        for (String n : normalized) {
            TagEntity e = byName.get(n);
            if (e == null) {
                e = new TagEntity();
                e.setName(n);
                e.setStatus(STATUS_APPROVED);
                e.setCreatedBy(1L);
                e.setCreatedAt(OffsetDateTime.now());
                tagMapper.insert(e);
                byName.put(n, e);
            }
            ids.add(e.getId());
        }
        return ids;
    }

    /** id → 名字（全部状态；编辑页回显用，含 pending/rejected） */
    public List<String> namesByIds(List<Long> ids) {
        if (ids == null || ids.isEmpty()) return List.of();
        Map<Long, String> byId = tagMapper.selectBatchIds(ids).stream()
                .collect(Collectors.toMap(TagEntity::getId, TagEntity::getName, (a, b) -> a));
        return ids.stream().map(byId::get).filter(java.util.Objects::nonNull).toList();
    }

    /** id → 名字（仅 approved；对外展示/筛选聚合用） */
    public List<String> approvedNamesByIds(List<Long> ids) {
        if (ids == null || ids.isEmpty()) return List.of();
        Map<Long, String> byId = tagMapper.selectList(new LambdaQueryWrapper<TagEntity>()
                        .in(TagEntity::getId, ids).eq(TagEntity::getStatus, STATUS_APPROVED))
                .stream().collect(Collectors.toMap(TagEntity::getId, TagEntity::getName, (a, b) -> a));
        return ids.stream().map(byId::get).filter(java.util.Objects::nonNull).toList();
    }

    /** 全部 approved 标签 id → 名字（题库级标签聚合用；标签表量小，直接全量查） */
    public Map<Long, String> approvedIdNameMap() {
        return tagMapper.selectList(new LambdaQueryWrapper<TagEntity>()
                        .eq(TagEntity::getStatus, STATUS_APPROVED))
                .stream().collect(Collectors.toMap(TagEntity::getId, TagEntity::getName, (a, b) -> a));
    }

    /** 标签名 → id（仅 approved；筛选用，非 approved 返回 null 表示不可筛） */
    public Long approvedIdByName(String name) {
        if (name == null || name.isBlank()) return null;
        TagEntity e = tagMapper.selectOne(new LambdaQueryWrapper<TagEntity>()
                .eq(TagEntity::getName, name.trim()).eq(TagEntity::getStatus, STATUS_APPROVED).last("LIMIT 1"));
        return e == null ? null : e.getId();
    }

    // ── 超管管理（增删改查） ──

    /** 超管直接新增标签（直接 approved，立即进入候选/展示；含并发撞唯一索引兜底） */
    @Transactional
    public TagView create(Long userId, String name) {
        String n = normalizeName(name);
        long exists = tagMapper.selectCount(new LambdaQueryWrapper<TagEntity>().eq(TagEntity::getName, n));
        if (exists > 0) throw ApiException.conflict("标签「" + n + "」已存在");
        TagEntity e = new TagEntity();
        e.setName(n);
        e.setStatus(STATUS_APPROVED);
        e.setCreatedBy(userId);
        e.setCreatedAt(OffsetDateTime.now());
        try {
            tagMapper.insert(e);
        } catch (org.springframework.dao.DuplicateKeyException ex) {
            throw ApiException.conflict("标签「" + n + "」已存在");
        }
        return toView(e, null);
    }

    /** 超管重命名标签（全局唯一校验，含并发撞唯一索引兜底） */
    @Transactional
    public TagView rename(Long id, String name) {
        String n = normalizeName(name);
        TagEntity e = requireTag(id);
        if (!e.getName().equals(n)) {
            long exists = tagMapper.selectCount(new LambdaQueryWrapper<TagEntity>()
                    .eq(TagEntity::getName, n).ne(TagEntity::getId, id));
            if (exists > 0) throw ApiException.conflict("标签「" + n + "」已存在");
            e.setName(n);
            try {
                tagMapper.updateById(e);
            } catch (org.springframework.dao.DuplicateKeyException ex) {
                throw ApiException.conflict("标签「" + n + "」已存在");
            }
        }
        return toView(e, null);
    }

    public TagPageResult manageList(String status, Long pageNo, Long pageSize, String keyword) {
        long p = pageNo == null || pageNo < 1 ? 1 : pageNo;
        long ps = pageSize == null || pageSize < 1 ? 20 : Math.min(pageSize, 100);
        // count 与列表查询分离：PG 不允许 COUNT(*) 带 ORDER BY，count wrapper 不带排序
        LambdaQueryWrapper<TagEntity> countW = new LambdaQueryWrapper<>();
        LambdaQueryWrapper<TagEntity> listW = new LambdaQueryWrapper<>();
        if (status != null && !status.isBlank() && !"all".equalsIgnoreCase(status)) {
            countW.eq(TagEntity::getStatus, status);
            listW.eq(TagEntity::getStatus, status);
        }
        if (keyword != null && !keyword.isBlank()) {
            countW.like(TagEntity::getName, keyword.trim());
            listW.like(TagEntity::getName, keyword.trim());
        }
        long total = tagMapper.selectCount(countW);
        List<TagEntity> rows = tagMapper.selectList(listW.orderByDesc(TagEntity::getCreatedAt)
                .last("LIMIT " + ps + " OFFSET " + (p - 1) * ps));
        // 批量查创建人名
        Set<Long> creatorIds = rows.stream().map(TagEntity::getCreatedBy).filter(java.util.Objects::nonNull).collect(Collectors.toSet());
        Map<Long, String> names = creatorIds.isEmpty() ? Map.of()
                : userMapper.selectBatchIds(creatorIds).stream()
                        .collect(Collectors.toMap(UserEntity::getId, u -> u.getRealName() != null ? u.getRealName() : u.getUsername(), (a, b) -> a));
        List<TagView> items = rows.stream().map(t -> toView(t, names.get(t.getCreatedBy()))).toList();
        return new TagPageResult(items, p, ps, total, statusCounts());
    }

    /** 各状态数量（管理弹框 tab 计数） */
    private Map<String, Long> statusCounts() {
        Map<String, Long> counts = new java.util.LinkedHashMap<>();
        counts.put("all", tagMapper.selectCount(null));
        counts.put(STATUS_PENDING, tagMapper.selectCount(new LambdaQueryWrapper<TagEntity>().eq(TagEntity::getStatus, STATUS_PENDING)));
        counts.put(STATUS_APPROVED, tagMapper.selectCount(new LambdaQueryWrapper<TagEntity>().eq(TagEntity::getStatus, STATUS_APPROVED)));
        counts.put(STATUS_REJECTED, tagMapper.selectCount(new LambdaQueryWrapper<TagEntity>().eq(TagEntity::getStatus, STATUS_REJECTED)));
        return counts;
    }

    private static String normalizeName(String name) {
        if (name == null || name.isBlank()) throw new ApiException(com.eduoj.common.error.ErrorCode.VALIDATION_FAILED, "标签名不能为空");
        String n = name.trim();
        if (n.length() > 32) throw new ApiException(com.eduoj.common.error.ErrorCode.VALIDATION_FAILED, "标签名不能超过 32 个字符");
        return n;
    }

    @Transactional
    public TagView review(Long id, boolean approved, Long reviewerId) {
        TagEntity e = requireTag(id);
        e.setStatus(approved ? STATUS_APPROVED : STATUS_REJECTED);
        e.setReviewedBy(reviewerId);
        e.setReviewedAt(OffsetDateTime.now());
        tagMapper.updateById(e);
        // 审核结果通知创建者
        if (e.getCreatedBy() != null && !e.getCreatedBy().equals(reviewerId)) {
            String verdict = approved ? "已通过审核" : "已驳回";
            notificationService.notify(e.getCreatedBy(), "audit_result",
                    "标签「" + e.getName() + "」" + verdict,
                    null, "/admin/problems", "tag", String.valueOf(e.getId()), reviewerId);
        }
        return toView(e, null);
    }

    @Transactional
    public void delete(Long id) {
        TagEntity e = requireTag(id);
        tagMapper.deleteById(e.getId());
    }

    private TagEntity requireTag(Long id) {
        TagEntity e = tagMapper.selectById(id);
        if (e == null) throw ApiException.notFound("标签不存在");
        return e;
    }

    private TagView toView(TagEntity t, String createdByName) {
        return new TagView(t.getId(), t.getName(), t.getStatus(), t.getCreatedBy(), createdByName,
                t.getCreatedAt() == null ? null : t.getCreatedAt().toString(),
                t.getReviewedBy(),
                t.getReviewedAt() == null ? null : t.getReviewedAt().toString());
    }
}
