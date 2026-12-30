package com.eduoj.contest.dto;

import com.eduoj.contest.entity.ContestEntity;
import com.eduoj.contest.entity.ContextProblemEntity;
import com.eduoj.problem.entity.ProblemEntity;
import lombok.Builder;
import lombok.Data;

import java.time.OffsetDateTime;
import java.util.Collections;
import java.util.List;
import java.util.Map;

@Data
@Builder
public class ContestView {

    private String id;
    /** 仅在新建活动题的响应中返回，不依赖题单排序。 */
    private String createdProblemId;
    private String slug;
    private String title;
    private String description;
    private String tagline;
    private DifficultyHint difficultyHint;
    private String creatorId;
    private String format;
    private String visibility;
    /** 仅管理端可见：是否已设置口令。学生端不回传明文。 */
    private Boolean hasPassword;
    private Boolean passwordRequired;
    private String password;
    private String status;
    private String startAt;
    private String endAt;
    // v2 移除: requireRegistration / registrationOpenAt / allowLateJoin
    private Integer participants;
    /** 题目总数（题单引用数；未开始/无查看权限时也返回，仅展示数量不泄露题目内容） */
    private Integer problemCount;
    private List<ContestProblemRefView> problems;
    private List<String> registeredUserIds;
    private Boolean allowVirtual;
    private Boolean rated;
    private Boolean examMode;
    private Boolean frozen;
    /** 置顶到列表 Hero（管理端手动设置） */
    private Boolean pinned;
    /** 当前用户是否已收藏 */
    private Boolean favorited;
    private Map<String, Object> competitive;
    // v2 移除 myRegistration(无报名机制)
    private AccessFlags access;
    private String createdAt;
    private String updatedAt;

    public static ContestView from(ContestEntity entity,
                                   List<ContestProblemRefView> problems,
                                   List<String> registeredUserIds,
                                   AccessFlags access,
                                   boolean includeSecrets,
                                   boolean includeContent) {
        boolean passwordContest = "password".equals(entity.getVisibility());
        boolean hasPassword = entity.getPassword() != null && !entity.getPassword().isBlank();
        return ContestView.builder()
                .id(entity.getId())
                .slug(entity.getSlug())
                .title(entity.getTitle())
                .description(includeContent ? entity.getDescription() : null)
                .tagline(includeContent ? entity.getTagline() : null)
                .difficultyHint(entity.getDifficultyLevel() == null
                        ? null
                        : new DifficultyHint(entity.getDifficultyLevel(), entity.getDifficultyText()))
                .creatorId(entity.getCreatorId() == null ? null : String.valueOf(entity.getCreatorId()))
                .format(entity.getFormat())
                .visibility(entity.getVisibility())
                .hasPassword(includeSecrets ? hasPassword : null)
                .passwordRequired(passwordContest && hasPassword)
                // 管理端编辑回显明文口令；历史哈希口令不回显，需重新设置
                .password(includeSecrets ? echoablePassword(entity.getPassword()) : null)
                .status(deriveStatus(entity))
                .startAt(toIso(entity.getStartAt()))
                .endAt(toIso(entity.getEndAt()))
                // v2 移除: requireRegistration / registrationOpenAt / allowLateJoin
                .participants(includeContent && entity.getParticipants() != null ? entity.getParticipants() : 0)
                .problems(includeContent && problems != null ? problems : Collections.emptyList())
                .registeredUserIds(includeSecrets && registeredUserIds != null ? registeredUserIds : Collections.emptyList())
                .allowVirtual(entity.getAllowVirtual() == null || entity.getAllowVirtual())
                .rated(Boolean.TRUE.equals(entity.getRated()))
                .examMode(Boolean.TRUE.equals(entity.getExamMode()))
                .frozen(resolveFrozen(entity))
                .pinned(Boolean.TRUE.equals(entity.getPinned()))
                .competitive(includeContent ? entity.getCompetitiveConfig() : Collections.emptyMap())
                .access(access)
                .createdAt(toIso(entity.getCreatedAt()))
                .updatedAt(toIso(entity.getUpdatedAt()))
                .build();
    }

    public static boolean resolveFrozen(ContestEntity entity) {
        if (entity == null) return false;
        Map<String, Object> competitive = entity.getCompetitiveConfig();
        if (competitive != null && competitive.get("freeze") instanceof Map<?, ?> freeze) {
            Object active = freeze.get("active");
            if (active instanceof Boolean b) return b;
            if (active != null) return Boolean.parseBoolean(String.valueOf(active));
        }
        return Boolean.TRUE.equals(entity.getFrozen());
    }

    private static String echoablePassword(String stored) {
        if (stored == null || stored.isBlank()) return null;
        // 兼容历史 BCrypt/编码口令：不可回显明文
        if (stored.startsWith("$") || stored.startsWith("{")) return null;
        return stored;
    }

    public static String deriveStatus(ContestEntity entity) {
        String lifecycle = entity.getLifecycleStatus();
        if ("draft".equals(lifecycle) || "archived".equals(lifecycle)) return lifecycle;
        OffsetDateTime now = OffsetDateTime.now();
        if (entity.getStartAt() != null && now.isBefore(entity.getStartAt())) return "waiting";
        if (entity.getEndAt() != null && !now.isBefore(entity.getEndAt())) return "ended";
        return "running";
    }

    private static String toIso(OffsetDateTime value) {
        return value == null ? null : value.toString();
    }

    // v2 移除 MyRegistration(无报名机制);虚拟参赛状态由 access.canJoinVirtual + 独立接口返回

    @Data
    @Builder
    public static class AccessFlags {
        private boolean canViewContent;
        private boolean canViewProblems;
        private boolean canSubmit;
        // v2 移除 canRegister(无报名机制)
        private boolean canEnter;
        private boolean canJoinVirtual;
        private boolean canManage;
        private boolean hasEntered;
        /** 当前用户是否已发起虚拟参赛（虚拟会话进行中/已结束均 true） */
        private boolean virtualParticipant;
        /** 当前虚拟会话窗口起点（ISO；未发起虚拟为 null） */
        private String virtualStartAt;
        /** 当前虚拟会话窗口终点（ISO；未发起虚拟为 null） */
        private String virtualEndAt;
        private String reason;
    }

    @Data
    @Builder
    public static class ContestProblemRefView {
        private String label;
        private String problemId;
        private Boolean released;
        private Integer score;
        private String aliasTitle;
        private Integer weight;
        private String problemTitle;
        private String problemDifficulty;
        private String problemKind;
        private String problemAssetScope;
        private String problemOwnerType;
        private String problemPracticeMode;   // acm | oi（作业/考试题单展示计分模式用）
        private Integer originProblemId;
        private String testcaseId;

        public static ContestProblemRefView from(ContextProblemEntity ref, ProblemEntity problem, Integer derivedScore) {
            return ContestProblemRefView.builder()
                    .label(ref.getLabel())
                    .problemId(problem == null || problem.getId() == null ? null : "P" + problem.getId())
                    .released(Boolean.TRUE.equals(ref.getReleased()))
                    .score(derivedScore)
                    .aliasTitle(ref.getAliasTitle())
                    .weight(ref.getWeight())
                    .problemTitle(problem == null ? null : problem.getTitle())
                    .problemDifficulty(problem == null ? null : problem.getDifficulty())
                    .problemKind(problem == null ? null : problem.getKind())
                    .problemAssetScope(problem == null ? null : problem.getAssetScope())
                    .problemOwnerType(problem == null ? null : problem.getOwnerType())
                    .problemPracticeMode(problem == null ? null : problem.getPracticeMode())
                    .originProblemId(problem == null ? null : problem.getOriginProblemId())
                    .testcaseId(problem == null ? null : problem.getTestcaseId())
                    .build();
        }
    }

    public record DifficultyHint(Integer level, String text) {}

    public static ContestView overview(ContestEntity entity,
                                       AccessFlags access,
                                       int problemCount,
                                       boolean includeSecrets) {
        boolean passwordContest = "password".equals(entity.getVisibility());
        boolean hasPassword = entity.getPassword() != null && !entity.getPassword().isBlank();
        return ContestView.builder()
                .id(entity.getId())
                .slug(entity.getSlug())
                .title(entity.getTitle())
                .description(entity.getDescription())
                .tagline(entity.getTagline())
                .difficultyHint(entity.getDifficultyLevel() == null
                        ? null
                        : new DifficultyHint(entity.getDifficultyLevel(), entity.getDifficultyText()))
                .creatorId(entity.getCreatorId() == null ? null : String.valueOf(entity.getCreatorId()))
                .format(entity.getFormat())
                .visibility(entity.getVisibility())
                .hasPassword(includeSecrets ? hasPassword : null)
                .passwordRequired(passwordContest && hasPassword)
                .password(includeSecrets ? echoablePassword(entity.getPassword()) : null)
                .status(deriveStatus(entity))
                .startAt(toIso(entity.getStartAt()))
                .endAt(toIso(entity.getEndAt()))
                .participants(entity.getParticipants() == null ? 0 : entity.getParticipants())
                .problemCount(problemCount)
                .problems(Collections.emptyList())
                .registeredUserIds(Collections.emptyList())
                .allowVirtual(entity.getAllowVirtual() == null || entity.getAllowVirtual())
                .rated(Boolean.TRUE.equals(entity.getRated()))
                .examMode(Boolean.TRUE.equals(entity.getExamMode()))
                .frozen(resolveFrozen(entity))
                .pinned(Boolean.TRUE.equals(entity.getPinned()))
                .competitive(entity.getCompetitiveConfig() == null ? Collections.emptyMap() : entity.getCompetitiveConfig())
                .access(access)
                .createdAt(toIso(entity.getCreatedAt()))
                .updatedAt(toIso(entity.getUpdatedAt()))
                .build();
    }
}
