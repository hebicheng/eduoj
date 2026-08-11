package com.eduoj.infra.notification.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.infra.notification.entity.AnnouncementEntity;
import com.eduoj.infra.notification.mapper.AnnouncementMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;

/**
 * 统一公告服务（scope: system/course/contest）：
 * 公告本体存于此表；订阅者推送由业务模块（课程/比赛公告创建处）调用 NotificationService 完成。
 */
@Service
@RequiredArgsConstructor
public class AnnouncementService {

    private final AnnouncementMapper announcementMapper;

    public AnnouncementEntity create(String scope, String targetId, String title, String contentMd,
                                     Boolean pinned, Long authorId) {
        if (title == null || title.isBlank()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "公告标题不能为空");
        if (!List.of("system", "course", "contest").contains(scope)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "公告范围只能是 system/course/contest");
        }
        AnnouncementEntity e = new AnnouncementEntity();
        e.setScope(scope);
        e.setTargetId(targetId);
        e.setTitle(title.trim());
        e.setContentMd(contentMd);
        e.setPinned(Boolean.TRUE.equals(pinned));
        e.setAuthorId(authorId);
        e.setCreatedAt(OffsetDateTime.now());
        announcementMapper.insert(e);
        return e;
    }

    /** 按 id 查公告（业务模块归属校验用） */
    public AnnouncementEntity findById(Long id) {
        return id == null ? null : announcementMapper.selectById(id);
    }

    /** 公告列表（scope 必填；targetId 可选；includeHidden=true 时管理端可见全部，否则过滤隐藏；分页 + pinned 置顶） */
    public List<Map<String, Object>> list(String scope, String targetId, boolean includeHidden, long pageNo, long pageSize) {
        long p = Math.max(1, pageNo);
        long ps = Math.min(Math.max(1, pageSize), 50);
        LambdaQueryWrapper<AnnouncementEntity> w = new LambdaQueryWrapper<AnnouncementEntity>()
                .eq(AnnouncementEntity::getScope, scope);
        if (targetId != null) w.eq(AnnouncementEntity::getTargetId, targetId);
        if (!includeHidden) w.eq(AnnouncementEntity::getHidden, false);
        w.orderByDesc(AnnouncementEntity::getPinned).orderByDesc(AnnouncementEntity::getCreatedAt)
                .last("LIMIT " + ps + " OFFSET " + (p - 1) * ps);
        return announcementMapper.selectList(w).stream().map(this::toMap).toList();
    }

    /** 全量公告列表（管理面板用：scope + targetId 全部，不分页） */
    public List<AnnouncementEntity> listAll(String scope, String targetId, boolean includeHidden) {
        LambdaQueryWrapper<AnnouncementEntity> w = new LambdaQueryWrapper<AnnouncementEntity>()
                .eq(AnnouncementEntity::getScope, scope);
        if (targetId != null) w.eq(AnnouncementEntity::getTargetId, targetId);
        if (!includeHidden) w.eq(AnnouncementEntity::getHidden, false);
        w.orderByDesc(AnnouncementEntity::getPinned).orderByDesc(AnnouncementEntity::getCreatedAt);
        return announcementMapper.selectList(w);
    }

    /** 更新公告（标题/内容/置顶/隐藏） */
    public AnnouncementEntity update(Long id, Map<String, Object> body) {
        AnnouncementEntity e = announcementMapper.selectById(id);
        if (e == null) throw new ApiException(ErrorCode.NOT_FOUND, "公告不存在");
        if (body.containsKey("title")) {
            String t = String.valueOf(body.get("title"));
            if (t == null || t.isBlank()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "公告标题不能为空");
            e.setTitle(t.trim());
        }
        if (body.containsKey("contentMd")) e.setContentMd(String.valueOf(body.get("contentMd")));
        if (body.containsKey("pinned")) e.setPinned(Boolean.parseBoolean(String.valueOf(body.get("pinned"))));
        if (body.containsKey("hidden")) e.setHidden(Boolean.parseBoolean(String.valueOf(body.get("hidden"))));
        e.setUpdatedAt(OffsetDateTime.now());
        announcementMapper.updateById(e);
        return e;
    }

    public boolean delete(Long id) {
        return announcementMapper.deleteById(id) > 0;
    }

    private Map<String, Object> toMap(AnnouncementEntity e) {
        Map<String, Object> m = new java.util.LinkedHashMap<>();
        m.put("id", e.getId());
        m.put("scope", e.getScope());
        m.put("targetId", e.getTargetId());
        m.put("title", e.getTitle());
        m.put("contentMd", e.getContentMd());
        m.put("pinned", Boolean.TRUE.equals(e.getPinned()));
        m.put("hidden", Boolean.TRUE.equals(e.getHidden()));
        m.put("authorId", e.getAuthorId());
        m.put("createdAt", e.getCreatedAt() == null ? null : e.getCreatedAt().toString());
        return m;
    }
}
