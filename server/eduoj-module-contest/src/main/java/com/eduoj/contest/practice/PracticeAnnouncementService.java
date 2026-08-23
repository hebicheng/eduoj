package com.eduoj.contest.practice;

import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.contest.dto.ContestAnnouncementView;
import com.eduoj.contest.entity.ContestEntity;
import com.eduoj.contest.mapper.ContestMapper;
import com.eduoj.contest.service.ContestAccess;
import com.eduoj.infra.notification.entity.AnnouncementEntity;
import com.eduoj.infra.notification.service.AnnouncementService;
import com.eduoj.user.entity.UserEntity;
import com.eduoj.user.mapper.UserMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.stream.Collectors;

/**
 * 练习公告（docs/23 §5）：数据沿用统一 announcements 表（scope=contest + targetId=练习 id），
 * 与比赛公告模型完全一致；仅访问门禁按练习语义（无报名/进入概念）。
 * 练习无参与者订阅，发布公告不推送站内通知。
 */
@Service
@RequiredArgsConstructor
public class PracticeAnnouncementService {

    private final ContestMapper contestMapper;
    private final UserMapper userMapper;
    private final AnnouncementService announcementService;

    public List<ContestAnnouncementView> list(Long userId, boolean canManageAll, String practiceId) {
        ContestEntity practice = mustPractice(practiceId);
        boolean isManager = ContestAccess.isManager(userId, canManageAll, practice);
        if (!isManager && "private".equals(practice.getVisibility())) {
            throw ApiException.notFound("练习不存在");
        }
        List<AnnouncementEntity> rows = announcementService.listAll("contest", practiceId, isManager);
        Map<Long, UserEntity> users = loadUsers(rows.stream()
                .map(AnnouncementEntity::getAuthorId).filter(Objects::nonNull).toList());
        return rows.stream().map(row -> toView(row, users.get(row.getAuthorId()))).toList();
    }

    @Transactional
    public ContestAnnouncementView create(Long userId, boolean canManageAll, String practiceId, Map<String, Object> body) {
        if (userId == null) throw ApiException.unauthorized();
        ContestEntity practice = mustPractice(practiceId);
        ContestAccess.ensureManage(userId, canManageAll, practice);
        String title = str(body.get("title"));
        String content = firstStr(body, "contentMd", "content", "body");
        if (title == null || title.isBlank()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "公告标题不能为空");
        if (content == null) content = "";
        AnnouncementEntity entity = announcementService.create("contest", practiceId,
                title.trim(), content, bool(body.get("pinned")), userId);
        return toView(entity, userMapper.selectById(userId));
    }

    @Transactional
    public ContestAnnouncementView update(Long userId, boolean canManageAll, String practiceId,
                                          String announcementId, Map<String, Object> body) {
        ContestEntity practice = mustPractice(practiceId);
        ContestAccess.ensureManage(userId, canManageAll, practice);
        AnnouncementEntity entity = requireOwned(practiceId, announcementId);
        AnnouncementEntity updated = announcementService.update(entity.getId(), body);
        return toView(updated, userMapper.selectById(updated.getAuthorId()));
    }

    @Transactional
    public void delete(Long userId, boolean canManageAll, String practiceId, String announcementId) {
        ContestEntity practice = mustPractice(practiceId);
        ContestAccess.ensureManage(userId, canManageAll, practice);
        AnnouncementEntity entity = requireOwned(practiceId, announcementId);
        announcementService.delete(entity.getId());
    }

    /** 归属校验：公告必须属于该练习，否则 404 */
    private AnnouncementEntity requireOwned(String practiceId, String announcementId) {
        AnnouncementEntity e = announcementService.findById(parseId(announcementId));
        if (e == null || !"contest".equals(e.getScope()) || !practiceId.equals(e.getTargetId())) {
            throw ApiException.notFound("公告不存在");
        }
        return e;
    }

    private static Long parseId(String announcementId) {
        try {
            return Long.valueOf(announcementId);
        } catch (NumberFormatException e) {
            throw ApiException.notFound("公告不存在");
        }
    }

    private ContestAnnouncementView toView(AnnouncementEntity entity, UserEntity author) {
        return ContestAnnouncementView.builder()
                .id(String.valueOf(entity.getId()))
                .contestId(entity.getTargetId())
                .authorId(entity.getAuthorId() == null ? null : String.valueOf(entity.getAuthorId()))
                .authorName(author == null ? null : (author.getRealName() != null && !author.getRealName().isBlank() ? author.getRealName() : author.getUsername()))
                .authorAvatar(author == null ? "?" : (author.getAvatarText() == null || author.getAvatarText().isBlank() ? "?" : author.getAvatarText()))
                .title(entity.getTitle())
                .contentMd(entity.getContentMd())
                .pinned(Boolean.TRUE.equals(entity.getPinned()))
                .hidden(Boolean.TRUE.equals(entity.getHidden()))
                .createdAt(entity.getCreatedAt() == null ? null : entity.getCreatedAt().toString())
                .updatedAt(entity.getUpdatedAt() == null ? null : entity.getUpdatedAt().toString())
                .build();
    }

    private Map<Long, UserEntity> loadUsers(List<Long> ids) {
        if (ids == null || ids.isEmpty()) return Map.of();
        return userMapper.selectBatchIds(ids).stream().filter(Objects::nonNull)
                .collect(Collectors.toMap(UserEntity::getId, u -> u, (a, b) -> a));
    }

    private ContestEntity mustPractice(String id) {
        ContestEntity practice = contestMapper.selectById(id);
        if (practice == null || !"practice".equals(practice.getOrigin())) {
            throw ApiException.notFound("练习不存在");
        }
        return practice;
    }

    private static String str(Object raw) {
        return raw == null ? null : String.valueOf(raw);
    }

    private static boolean bool(Object raw) {
        if (raw instanceof Boolean b) return b;
        if (raw == null) return false;
        return Boolean.parseBoolean(String.valueOf(raw));
    }

    private String firstStr(Map<String, Object> body, String... keys) {
        if (body == null || keys == null) return null;
        for (String key : keys) {
            Object raw = body.get(key);
            if (raw == null) continue;
            String value = String.valueOf(raw);
            if (!value.isBlank() && !"null".equalsIgnoreCase(value)) return value;
        }
        for (String key : keys) {
            if (body.containsKey(key) && body.get(key) != null) {
                return String.valueOf(body.get(key));
            }
        }
        return null;
    }
}
