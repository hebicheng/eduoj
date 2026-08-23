package com.eduoj.contest.practice;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.contest.dto.ContestClarificationView;
import com.eduoj.contest.entity.ContestClarificationEntity;
import com.eduoj.contest.entity.ContestEntity;
import com.eduoj.contest.mapper.ContestClarificationMapper;
import com.eduoj.contest.mapper.ContestMapper;
import com.eduoj.contest.service.ContestAccess;
import com.eduoj.infra.notification.entity.AnnouncementEntity;
import com.eduoj.infra.notification.service.AnnouncementService;
import com.eduoj.user.entity.UserEntity;
import com.eduoj.user.mapper.UserMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

/**
 * 练习答疑/讨论（docs/23 §5）：复用比赛答疑模型（contest_clarifications 表 + ContestClarificationView），
 * 行为与比赛一致（管理端可配置 interaction.clarificationEnabled）；
 * 仅访问门禁按练习语义——无报名/进入概念，登录用户可提问。
 */
@Service
@RequiredArgsConstructor
public class PracticeClarificationService {

    private final ContestMapper contestMapper;
    private final ContestClarificationMapper clarificationMapper;
    private final AnnouncementService announcementService;
    private final UserMapper userMapper;

    public List<ContestClarificationView> list(Long userId, boolean canManageAll, String practiceId) {
        if (userId == null) throw ApiException.unauthorized();
        ContestEntity practice = mustPractice(practiceId);
        boolean isManager = ContestAccess.isManager(userId, canManageAll, practice);
        ensureClarificationEnabled(practice, isManager);
        if (!isManager && "private".equals(practice.getVisibility())) {
            throw ApiException.notFound("练习不存在");
        }
        List<ContestClarificationEntity> rows = clarificationMapper.selectList(Wrappers.lambdaQuery(ContestClarificationEntity.class)
                .eq(ContestClarificationEntity::getContestId, practiceId)
                .orderByDesc(ContestClarificationEntity::getCreatedAt));
        // 非管理员仅看自己提问 + 已回复公开答疑（与比赛一致）
        if (!isManager) {
            rows = rows.stream()
                    .filter(row -> !Boolean.TRUE.equals(row.getHidden()))
                    .filter(row -> Objects.equals(row.getAuthorId(), userId) || "answered".equals(row.getStatus())
                            || (row.getReplyMd() != null && !row.getReplyMd().isBlank()))
                    .toList();
        }
        Set<Long> ids = new HashSet<>();
        for (ContestClarificationEntity row : rows) {
            if (row.getAuthorId() != null) ids.add(row.getAuthorId());
            if (row.getReplyAuthorId() != null) ids.add(row.getReplyAuthorId());
        }
        Map<Long, UserEntity> users = loadUsers(ids.stream().toList());
        return rows.stream().map(row -> toView(row, users)).toList();
    }

    @Transactional
    public ContestClarificationView create(Long userId, boolean canManageAll, String practiceId, Map<String, Object> body) {
        if (userId == null) throw ApiException.unauthorized();
        ContestEntity practice = mustPractice(practiceId);
        boolean isManager = ContestAccess.isManager(userId, canManageAll, practice);
        ensureClarificationEnabled(practice, isManager);
        if (!isManager && "private".equals(practice.getVisibility())) {
            throw ApiException.notFound("练习不存在");
        }
        String title = str(body.get("title"));
        String content = firstStr(body, "contentMd", "content", "body");
        if (title == null || title.isBlank()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "标题不能为空");
        ContestClarificationEntity entity = new ContestClarificationEntity();
        entity.setId("cq-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12));
        entity.setContestId(practiceId);
        entity.setAuthorId(userId);
        String label = str(body.get("problemLabel"));
        entity.setProblemLabel(label == null || label.isBlank() ? null : label.trim().toUpperCase());
        entity.setTitle(title.trim());
        entity.setContentMd(content == null ? "" : content);
        entity.setStatus("open");
        entity.setHidden(false);
        entity.setCreatedAt(OffsetDateTime.now());
        entity.setUpdatedAt(OffsetDateTime.now());
        clarificationMapper.insert(entity);
        return toView(entity, loadUsers(List.of(userId)));
    }

    @Transactional
    public ContestClarificationView reply(Long userId, boolean canManageAll, String practiceId,
                                          String clarificationId, Map<String, Object> body) {
        if (userId == null) throw ApiException.unauthorized();
        ContestEntity practice = mustPractice(practiceId);
        ensureClarificationEnabled(practice, true);
        ContestAccess.ensureManage(userId, canManageAll, practice);
        ContestClarificationEntity entity = requireOwned(practiceId, clarificationId);
        String reply = firstStr(body, "replyMd", "content", "reply");
        if (reply == null || reply.isBlank()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "回复内容不能为空");
        entity.setReplyMd(reply);
        entity.setReplyAuthorId(userId);
        entity.setRepliedAt(OffsetDateTime.now());
        entity.setStatus("answered");
        entity.setUpdatedAt(OffsetDateTime.now());
        clarificationMapper.updateById(entity);
        Set<Long> ids = new HashSet<>();
        ids.add(entity.getAuthorId());
        ids.add(userId);
        return toView(entity, loadUsers(ids.stream().toList()));
    }

    @Transactional
    public void close(Long userId, boolean canManageAll, String practiceId, String clarificationId) {
        ContestEntity practice = mustPractice(practiceId);
        ensureClarificationEnabled(practice, true);
        ContestAccess.ensureManage(userId, canManageAll, practice);
        ContestClarificationEntity entity = requireOwned(practiceId, clarificationId);
        entity.setStatus("closed");
        entity.setUpdatedAt(OffsetDateTime.now());
        clarificationMapper.updateById(entity);
    }

    @Transactional
    public ContestClarificationView updateModeration(Long userId, boolean canManageAll, String practiceId,
                                                     String clarificationId, Map<String, Object> body) {
        ContestEntity practice = mustPractice(practiceId);
        ensureClarificationEnabled(practice, true);
        ContestAccess.ensureManage(userId, canManageAll, practice);
        ContestClarificationEntity entity = requireOwned(practiceId, clarificationId);
        if (!body.containsKey("hidden")) throw new ApiException(ErrorCode.VALIDATION_FAILED, "仅支持更新答疑隐藏状态");
        entity.setHidden(Boolean.parseBoolean(String.valueOf(body.get("hidden"))));
        entity.setUpdatedAt(OffsetDateTime.now());
        clarificationMapper.updateById(entity);
        Set<Long> ids = new HashSet<>();
        if (entity.getAuthorId() != null) ids.add(entity.getAuthorId());
        if (entity.getReplyAuthorId() != null) ids.add(entity.getReplyAuthorId());
        return toView(entity, loadUsers(ids.stream().toList()));
    }

    @Transactional
    public void delete(Long userId, boolean canManageAll, String practiceId, String clarificationId) {
        ContestEntity practice = mustPractice(practiceId);
        ensureClarificationEnabled(practice, true);
        ContestAccess.ensureManage(userId, canManageAll, practice);
        ContestClarificationEntity entity = requireOwned(practiceId, clarificationId);
        clarificationMapper.deleteById(clarificationId);
    }

    @Transactional
    public ContestClarificationView promoteToAnnouncement(Long userId, boolean canManageAll, String practiceId,
                                                          String clarificationId) {
        if (userId == null) throw ApiException.unauthorized();
        ContestEntity practice = mustPractice(practiceId);
        ensureClarificationEnabled(practice, true);
        ContestAccess.ensureManage(userId, canManageAll, practice);
        ContestClarificationEntity entity = requireOwned(practiceId, clarificationId);
        String reply = entity.getReplyMd() == null || entity.getReplyMd().isBlank() ? "（管理员已在答疑区回复）" : entity.getReplyMd();
        String body = (entity.getContentMd() == null ? "" : entity.getContentMd())
                + "\n\n答：\n" + reply;
        announcementService.create("contest", practiceId,
                "[答疑升级] " + (entity.getTitle() == null ? "说明" : entity.getTitle()),
                body, false, userId);
        entity.setStatus("answered");
        entity.setUpdatedAt(OffsetDateTime.now());
        clarificationMapper.updateById(entity);
        Set<Long> ids = new HashSet<>();
        if (entity.getAuthorId() != null) ids.add(entity.getAuthorId());
        ids.add(userId);
        if (entity.getReplyAuthorId() != null) ids.add(entity.getReplyAuthorId());
        return toView(entity, loadUsers(ids.stream().toList()));
    }

    private ContestClarificationEntity requireOwned(String practiceId, String clarificationId) {
        ContestClarificationEntity entity = clarificationMapper.selectById(clarificationId);
        if (entity == null || !practiceId.equals(entity.getContestId())) {
            throw ApiException.notFound("答疑不存在");
        }
        return entity;
    }

    private ContestClarificationView toView(ContestClarificationEntity entity, Map<Long, UserEntity> users) {
        UserEntity author = users.get(entity.getAuthorId());
        UserEntity replyAuthor = users.get(entity.getReplyAuthorId());
        return ContestClarificationView.builder()
                .id(entity.getId())
                .contestId(entity.getContestId())
                .authorId(entity.getAuthorId() == null ? null : String.valueOf(entity.getAuthorId()))
                .authorName(displayName(author))
                .authorAvatar(avatar(author))
                .authorAvatarUrl(author == null ? null : author.getAvatarUrl())
                .problemLabel(entity.getProblemLabel())
                .title(entity.getTitle())
                .contentMd(entity.getContentMd())
                .replyMd(entity.getReplyMd())
                .replyAuthorId(entity.getReplyAuthorId() == null ? null : String.valueOf(entity.getReplyAuthorId()))
                .replyAuthorName(displayName(replyAuthor))
                .replyAuthorAvatarUrl(replyAuthor == null ? null : replyAuthor.getAvatarUrl())
                .repliedAt(entity.getRepliedAt() == null ? null : entity.getRepliedAt().toString())
                .status(entity.getStatus())
                .hidden(Boolean.TRUE.equals(entity.getHidden()))
                .createdAt(entity.getCreatedAt() == null ? null : entity.getCreatedAt().toString())
                .updatedAt(entity.getUpdatedAt() == null ? null : entity.getUpdatedAt().toString())
                .build();
    }

    /** 答疑开关门禁：管理员/超管可预览（关闭时管理端仍可查看/管理），普通用户关闭时 403。 */
    private void ensureClarificationEnabled(ContestEntity practice, boolean isManager) {
        if (isManager) return;
        if (!PracticeConfig.interactionEnabled(practice, "clarificationEnabled", true)) {
            throw new ApiException(ErrorCode.DISCUSSION_DISABLED, "本练习未开启答疑区");
        }
    }

    private ContestEntity mustPractice(String id) {
        ContestEntity practice = contestMapper.selectById(id);
        if (practice == null || !"practice".equals(practice.getOrigin())) {
            throw ApiException.notFound("练习不存在");
        }
        return practice;
    }

    private Map<Long, UserEntity> loadUsers(List<Long> ids) {
        if (ids == null || ids.isEmpty()) return Map.of();
        return userMapper.selectBatchIds(ids).stream().filter(Objects::nonNull)
                .collect(Collectors.toMap(UserEntity::getId, u -> u, (a, b) -> a));
    }

    private static String displayName(UserEntity u) {
        if (u == null) return null;
        if (u.getRealName() != null && !u.getRealName().isBlank()) return u.getRealName();
        if (u.getHandle() != null && !u.getHandle().isBlank()) return u.getHandle();
        return u.getUsername();
    }

    private static String avatar(UserEntity u) {
        if (u == null) return "?";
        if (u.getAvatarText() != null && !u.getAvatarText().isBlank()) return u.getAvatarText();
        String name = displayName(u);
        return name == null || name.isBlank() ? "?" : name.substring(0, 1);
    }

    private static String str(Object raw) {
        return raw == null ? null : String.valueOf(raw);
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
