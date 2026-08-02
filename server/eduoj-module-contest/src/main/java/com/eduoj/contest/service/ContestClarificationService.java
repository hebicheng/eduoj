package com.eduoj.contest.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.contest.dto.ContestClarificationView;
import com.eduoj.contest.entity.ContestAnnouncementEntity;
import com.eduoj.contest.entity.ContestClarificationEntity;
import com.eduoj.contest.entity.ContestEntity;
import com.eduoj.contest.mapper.ContestAnnouncementMapper;
import com.eduoj.contest.mapper.ContestClarificationMapper;
import com.eduoj.contest.mapper.ContestMapper;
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

@Service
@RequiredArgsConstructor
public class ContestClarificationService {

    private final ContestMapper contestMapper;
    private final ContestClarificationMapper clarificationMapper;
    private final ContestAnnouncementMapper announcementMapper;
    private final UserMapper userMapper;
    private final ContestAuditService contestAuditService;
    private final ContestPermissionService contestPermissionService;

    public List<ContestClarificationView> list(Long userId, boolean canManageAll, String contestId) {
        ContestEntity contest = mustContest(contestId);
        ensureClarificationEnabled(contest);
        ContestAccessDecision decision = contestPermissionService.decide(userId, canManageAll, contest);
        contestPermissionService.requireParticipant(decision, "查看答疑");
        boolean isManager = decision.manager();
        List<ContestClarificationEntity> rows = clarificationMapper.selectList(Wrappers.lambdaQuery(ContestClarificationEntity.class)
                .eq(ContestClarificationEntity::getContestId, contestId)
                .orderByDesc(ContestClarificationEntity::getCreatedAt));
        // 非管理员仅看自己提问 + 已回复公开答疑
        if (!isManager) {
            rows = rows.stream()
                    .filter(row -> !Boolean.TRUE.equals(row.getHidden()))
                    .filter(row -> Objects.equals(row.getAuthorId(), userId) || "answered".equals(row.getStatus()) || (row.getReplyMd() != null && !row.getReplyMd().isBlank()))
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
    public ContestClarificationView create(Long userId, boolean canManageAll, String contestId, Map<String, Object> body) {
        if (userId == null) throw ApiException.unauthorized();
        ContestEntity contest = mustContest(contestId);
        ensureClarificationEnabled(contest);
        ContestAccessDecision decision = contestPermissionService.decide(userId, canManageAll, contest);
        contestPermissionService.requireParticipant(decision, "提问");
        String title = str(body.get("title"));
        String content = firstStr(body, "contentMd", "content", "body");
        if (title == null || title.isBlank()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "标题不能为空");
        ContestClarificationEntity entity = new ContestClarificationEntity();
        entity.setId("cq-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12));
        entity.setContestId(contestId);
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
    public ContestClarificationView reply(Long userId, boolean canManageAll, String contestId, String clarificationId, Map<String, Object> body) {
        if (userId == null) throw ApiException.unauthorized();
        ContestEntity contest = mustContest(contestId);
        ensureClarificationEnabled(contest);
        ensureManage(userId, canManageAll, contest);
        ContestClarificationEntity entity = clarificationMapper.selectById(clarificationId);
        if (entity == null || !contestId.equals(entity.getContestId())) throw ApiException.notFound("答疑不存在");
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
    public void close(Long userId, boolean canManageAll, String contestId, String clarificationId) {
        ContestEntity contest = mustContest(contestId);
        ensureManage(userId, canManageAll, contest);
        ContestClarificationEntity entity = clarificationMapper.selectById(clarificationId);
        if (entity == null || !contestId.equals(entity.getContestId())) throw ApiException.notFound("答疑不存在");
        entity.setStatus("closed");
        entity.setUpdatedAt(OffsetDateTime.now());
        clarificationMapper.updateById(entity);
    }

    @Transactional
    public ContestClarificationView updateModeration(Long userId, boolean canManageAll, String contestId, String clarificationId, Map<String, Object> body) {
        ContestEntity contest = mustContest(contestId);
        ensureManage(userId, canManageAll, contest);
        ContestClarificationEntity entity = clarificationMapper.selectById(clarificationId);
        if (entity == null || !contestId.equals(entity.getContestId())) throw ApiException.notFound("答疑不存在");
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
    public void delete(Long userId, boolean canManageAll, String contestId, String clarificationId) {
        ContestEntity contest = mustContest(contestId);
        ensureManage(userId, canManageAll, contest);
        ContestClarificationEntity entity = clarificationMapper.selectById(clarificationId);
        if (entity == null || !contestId.equals(entity.getContestId())) throw ApiException.notFound("答疑不存在");
        clarificationMapper.deleteById(clarificationId);
    }

    @Transactional
    public ContestClarificationView promoteToAnnouncement(Long userId, boolean canManageAll, String contestId, String clarificationId) {
        if (userId == null) throw ApiException.unauthorized();
        ContestEntity contest = mustContest(contestId);
        ensureManage(userId, canManageAll, contest);
        ContestClarificationEntity entity = clarificationMapper.selectById(clarificationId);
        if (entity == null || !contestId.equals(entity.getContestId())) throw ApiException.notFound("答疑不存在");
        String reply = entity.getReplyMd();
        if (reply == null || reply.isBlank()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "请先官方回复后再升级为公告");
        }
        ContestAnnouncementEntity ann = new ContestAnnouncementEntity();
        ann.setId("ca-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12));
        ann.setContestId(contestId);
        ann.setAuthorId(userId);
        ann.setTitle("[答疑升级] " + (entity.getTitle() == null ? "说明" : entity.getTitle()));
        String label = entity.getProblemLabel();
                String body = (label == null || label.isBlank() ? "" : ("题目 " + label + "\n\n"))
                + "问：\n" + (entity.getContentMd() == null ? "" : entity.getContentMd())
                + "\n\n答：\n" + reply;
        ann.setContentMd(body);
        ann.setPinned(false);
        ann.setCreatedAt(OffsetDateTime.now());
        ann.setUpdatedAt(OffsetDateTime.now());
        announcementMapper.insert(ann);

        entity.setStatus("answered");
        entity.setUpdatedAt(OffsetDateTime.now());
        clarificationMapper.updateById(entity);
        contestAuditService.record(userId, contestId, "clarification_promote", Map.of(
                "clarificationId", clarificationId,
                "announcementId", ann.getId()
        ));
        Set<Long> ids = new HashSet<>();
        if (entity.getAuthorId() != null) ids.add(entity.getAuthorId());
        ids.add(userId);
        if (entity.getReplyAuthorId() != null) ids.add(entity.getReplyAuthorId());
        return toView(entity, loadUsers(ids.stream().toList()));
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
                .problemLabel(entity.getProblemLabel())
                .title(entity.getTitle())
                .contentMd(entity.getContentMd())
                .replyMd(entity.getReplyMd())
                .replyAuthorId(entity.getReplyAuthorId() == null ? null : String.valueOf(entity.getReplyAuthorId()))
                .replyAuthorName(displayName(replyAuthor))
                .repliedAt(entity.getRepliedAt() == null ? null : entity.getRepliedAt().toString())
                .status(entity.getStatus())
                .hidden(Boolean.TRUE.equals(entity.getHidden()))
                .createdAt(entity.getCreatedAt() == null ? null : entity.getCreatedAt().toString())
                .updatedAt(entity.getUpdatedAt() == null ? null : entity.getUpdatedAt().toString())
                .build();
    }

    private boolean isManager(Long userId, boolean canManageAll, ContestEntity contest) {
        return ContestAccess.isManager(userId, canManageAll, contest);
    }

    private void ensureClarificationEnabled(ContestEntity contest) {
        if (!ContestCompetitiveConfig.interactionEnabled(contest, "clarificationEnabled", true)) {
            throw new ApiException(ErrorCode.DISCUSSION_DISABLED, "本场比赛未开启答疑区");
        }
    }

    private ContestEntity mustContest(String id) {
        ContestEntity contest = contestMapper.selectById(id);
        if (contest == null) throw ApiException.notFound("比赛不存在");
        return contest;
    }

    private void ensureManage(Long userId, boolean canManageAll, ContestEntity contest) {
        ContestAccess.ensureManage(userId, canManageAll, contest);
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
        // allow empty string for contentMd specifically if present
        for (String key : keys) {
            if (body.containsKey(key) && body.get(key) != null) {
                return String.valueOf(body.get(key));
            }
        }
        return null;
    }
}
