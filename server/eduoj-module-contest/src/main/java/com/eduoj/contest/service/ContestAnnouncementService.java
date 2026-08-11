package com.eduoj.contest.service;

import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.contest.dto.ContestAnnouncementView;
import com.eduoj.contest.entity.ContestEntity;
import com.eduoj.contest.mapper.ContestMapper;
import com.eduoj.contest.mapper.ContestRegistrationMapper;
import com.eduoj.infra.notification.entity.AnnouncementEntity;
import com.eduoj.infra.notification.service.AnnouncementService;
import com.eduoj.infra.notification.service.NotificationService;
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
 * 比赛公告（docs/20 统一表）：数据存统一 announcements 表（scope=contest），
 * 管理权限沿用比赛模块语义（ContestPermissionService）；创建时推送注册参与者。
 */
@Service
@RequiredArgsConstructor
public class ContestAnnouncementService {

    private final ContestMapper contestMapper;
    private final UserMapper userMapper;
    private final ContestPermissionService contestPermissionService;
    private final NotificationService notificationService;
    private final ContestRegistrationMapper registrationMapper;
    private final AnnouncementService announcementService;

    public List<ContestAnnouncementView> list(Long userId, boolean canManageAll, String contestId) {
        ContestEntity contest = mustContest(contestId);
        contestPermissionService.requireContentRead(contestPermissionService.decide(userId, canManageAll, contest));
        boolean isManager = contestPermissionService.decide(userId, canManageAll, contest).manager();
        List<AnnouncementEntity> rows = announcementService.listAll("contest", contestId, isManager);
        Map<Long, UserEntity> users = loadUsers(rows.stream()
                .map(AnnouncementEntity::getAuthorId).filter(Objects::nonNull).toList());
        return rows.stream().map(row -> toView(row, users.get(row.getAuthorId()))).toList();
    }

    @Transactional
    public ContestAnnouncementView create(Long userId, boolean canManageAll, String contestId, Map<String, Object> body) {
        if (userId == null) throw ApiException.unauthorized();
        ContestEntity contest = mustContest(contestId);
        ensureManage(userId, canManageAll, contest);
        String title = str(body.get("title"));
        String content = firstStr(body, "contentMd", "content", "body");
        if (title == null || title.isBlank()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "公告标题不能为空");
        if (content == null) content = "";
        AnnouncementEntity entity = announcementService.create("contest", contestId,
                title.trim(), content, bool(body.get("pinned")), userId);
        // 公告订阅推送：通知比赛注册参与者；title 带比赛名便于通知中心识别来源，bizId=公告 id（与系统/课程公告一致）
        List<Long> participantIds = registrationMapper.selectList(new com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper<com.eduoj.contest.entity.ContestRegistrationEntity>()
                        .eq(com.eduoj.contest.entity.ContestRegistrationEntity::getContestId, contestId))
                .stream().map(com.eduoj.contest.entity.ContestRegistrationEntity::getUserId).distinct().toList();
        notificationService.notifyMany(participantIds, "announce",
                "比赛公告 · " + contest.getTitle() + "：" + entity.getTitle(),
                entity.getContentMd(), "/contests/" + contestId, "contest", String.valueOf(entity.getId()), userId);
        return toView(entity, userMapper.selectById(userId));
    }

    @Transactional
    public ContestAnnouncementView update(Long userId, boolean canManageAll, String contestId, String announcementId, Map<String, Object> body) {
        ContestEntity contest = mustContest(contestId);
        ensureManage(userId, canManageAll, contest);
        AnnouncementEntity entity = requireOwned(contestId, announcementId);
        AnnouncementEntity updated = announcementService.update(entity.getId(), body);
        return toView(updated, userMapper.selectById(updated.getAuthorId()));
    }

    @Transactional
    public void delete(Long userId, boolean canManageAll, String contestId, String announcementId) {
        ContestEntity contest = mustContest(contestId);
        ensureManage(userId, canManageAll, contest);
        AnnouncementEntity entity = requireOwned(contestId, announcementId);
        announcementService.delete(entity.getId());
    }

    /** 归属校验：公告必须属于该比赛，否则 404 */
    private AnnouncementEntity requireOwned(String contestId, String announcementId) {
        AnnouncementEntity e = announcementService.findById(parseId(announcementId));
        if (e == null || !"contest".equals(e.getScope()) || !contestId.equals(e.getTargetId())) {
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

    private ContestEntity mustContest(String id) {
        ContestEntity contest = contestMapper.selectById(id);
        if (contest == null) throw ApiException.notFound("比赛不存在");
        return contest;
    }

    private void ensureManage(Long userId, boolean canManageAll, ContestEntity contest) {
        ContestAccess.ensureManage(userId, canManageAll, contest);
    }

    private static String str(Object raw) {
        if (raw == null) return null;
        return String.valueOf(raw);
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
        // allow empty string for contentMd specifically if present
        for (String key : keys) {
            if (body.containsKey(key) && body.get(key) != null) {
                return String.valueOf(body.get(key));
            }
        }
        return null;
    }
}
