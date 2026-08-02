package com.eduoj.contest.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.contest.dto.ContestAnnouncementView;
import com.eduoj.contest.entity.ContestAnnouncementEntity;
import com.eduoj.contest.entity.ContestEntity;
import com.eduoj.contest.mapper.ContestAnnouncementMapper;
import com.eduoj.contest.mapper.ContestMapper;
import com.eduoj.user.entity.UserEntity;
import com.eduoj.user.mapper.UserMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class ContestAnnouncementService {

    private final ContestMapper contestMapper;
    private final ContestAnnouncementMapper announcementMapper;
    private final UserMapper userMapper;
    private final ContestPermissionService contestPermissionService;

    public List<ContestAnnouncementView> list(Long userId, boolean canManageAll, String contestId) {
        ContestEntity contest = mustContest(contestId);
        contestPermissionService.requireContentRead(contestPermissionService.decide(userId, canManageAll, contest));
        boolean isManager = contestPermissionService.decide(userId, canManageAll, contest).manager();
        List<ContestAnnouncementEntity> rows = announcementMapper.selectList(Wrappers.lambdaQuery(ContestAnnouncementEntity.class)
                .eq(ContestAnnouncementEntity::getContestId, contestId)
                .orderByDesc(ContestAnnouncementEntity::getPinned)
                .orderByDesc(ContestAnnouncementEntity::getCreatedAt));
        if (!isManager) rows = rows.stream().filter(row -> !Boolean.TRUE.equals(row.getHidden())).toList();
        Map<Long, UserEntity> users = loadUsers(rows.stream().map(ContestAnnouncementEntity::getAuthorId).filter(Objects::nonNull).toList());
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
        ContestAnnouncementEntity entity = new ContestAnnouncementEntity();
        entity.setId("ca-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12));
        entity.setContestId(contestId);
        entity.setAuthorId(userId);
        entity.setTitle(title.trim());
        entity.setContentMd(content);
        entity.setPinned(bool(body.get("pinned")));
        entity.setHidden(false);
        entity.setCreatedAt(OffsetDateTime.now());
        entity.setUpdatedAt(OffsetDateTime.now());
        announcementMapper.insert(entity);
        return toView(entity, userMapper.selectById(userId));
    }

    @Transactional
    public ContestAnnouncementView update(Long userId, boolean canManageAll, String contestId, String announcementId, Map<String, Object> body) {
        ContestEntity contest = mustContest(contestId);
        ensureManage(userId, canManageAll, contest);
        ContestAnnouncementEntity entity = announcementMapper.selectById(announcementId);
        if (entity == null || !contestId.equals(entity.getContestId())) throw ApiException.notFound("公告不存在");
        if (body.containsKey("title")) {
            String title = str(body.get("title"));
            if (title == null || title.isBlank()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "公告标题不能为空");
            entity.setTitle(title.trim());
        }
        if (body.containsKey("contentMd")) entity.setContentMd(str(body.get("contentMd")) == null ? "" : str(body.get("contentMd")));
        if (body.containsKey("pinned")) entity.setPinned(bool(body.get("pinned")));
        if (body.containsKey("hidden")) entity.setHidden(bool(body.get("hidden")));
        entity.setUpdatedAt(OffsetDateTime.now());
        announcementMapper.updateById(entity);
        return toView(entity, userMapper.selectById(entity.getAuthorId()));
    }

    @Transactional
    public void delete(Long userId, boolean canManageAll, String contestId, String announcementId) {
        ContestEntity contest = mustContest(contestId);
        ensureManage(userId, canManageAll, contest);
        ContestAnnouncementEntity entity = announcementMapper.selectById(announcementId);
        if (entity == null || !contestId.equals(entity.getContestId())) throw ApiException.notFound("公告不存在");
        announcementMapper.deleteById(announcementId);
    }

    private ContestAnnouncementView toView(ContestAnnouncementEntity entity, UserEntity author) {
        return ContestAnnouncementView.builder()
                .id(entity.getId())
                .contestId(entity.getContestId())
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
