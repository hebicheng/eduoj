package com.eduoj.app.web;

import com.eduoj.common.api.ApiResponse;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.common.security.Capability;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.contest.entity.ContestRegistrationEntity;
import com.eduoj.contest.mapper.ContestMapper;
import com.eduoj.contest.mapper.ContestRegistrationMapper;
import com.eduoj.course.entity.CourseMemberEntity;
import com.eduoj.course.mapper.CourseMapper;
import com.eduoj.course.mapper.CourseMemberMapper;
import com.eduoj.infra.notification.entity.AnnouncementEntity;
import com.eduoj.infra.notification.mapper.AnnouncementMapper;
import com.eduoj.infra.notification.service.AnnouncementService;
import com.eduoj.infra.notification.service.NotificationService;
import com.eduoj.user.entity.UserEntity;
import com.eduoj.user.mapper.UserMapper;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** 统一公告接口：系统公告全站可读，创建需超管；课程/比赛公告走各自模块（本接口主要承载 system） */
@RestController
@RequiredArgsConstructor
public class AnnouncementController {

    private final AnnouncementService announcementService;
    private final NotificationService notificationService;
    private final UserMapper userMapper;
    private final AnnouncementMapper announcementMapper;
    private final CourseMemberMapper courseMemberMapper;
    private final ContestRegistrationMapper registrationMapper;
    private final CourseMapper courseMapper;
    private final ContestMapper contestMapper;

    /**
     * 我的公告聚合流（工作台公告卡片）：系统公告 + 我加入课程的公告 + 我参加比赛的公告，
     * 按时间倒序内存分页（数据量小，避免跨表 SQL 聚合复杂度）。
     */
    @GetMapping("/api/announcements/my")
    public ApiResponse<Map<String, Object>> myAnnouncements(@AuthenticationPrincipal AuthPrincipal me,
                                                            @RequestParam(defaultValue = "1") long pageNo,
                                                            @RequestParam(defaultValue = "10") long pageSize) {
        if (me == null) throw ApiException.unauthorized();
        long userId = me.userId();
        List<AnnouncementEntity> all = new ArrayList<>(announcementMapper.selectList(
                new LambdaQueryWrapper<AnnouncementEntity>()
                        .eq(AnnouncementEntity::getScope, "system")
                        .eq(AnnouncementEntity::getHidden, false)));
        // 我加入的课程公告（课程数字 id → 统一表字符串 target_id）
        List<Long> courseIds = courseMemberMapper.selectList(Wrappers.lambdaQuery(CourseMemberEntity.class)
                        .eq(CourseMemberEntity::getUserId, userId)
                        .exists("SELECT 1 FROM courses c WHERE c.id=course_members.course_id "
                                + "AND (course_members.role IN ('owner','teacher') OR (NOT c.hidden AND c.status <> 'draft'))"))
                .stream().map(CourseMemberEntity::getCourseId).distinct().toList();
        if (!courseIds.isEmpty()) {
            all.addAll(announcementMapper.selectList(new LambdaQueryWrapper<AnnouncementEntity>()
                    .eq(AnnouncementEntity::getScope, "course")
                    .eq(AnnouncementEntity::getHidden, false)
                    .in(AnnouncementEntity::getTargetId, courseIds.stream().map(String::valueOf).toList())));
        }
        // 我参加的比赛公告（比赛字符串 id）
        List<String> contestIds = registrationMapper.selectList(Wrappers.lambdaQuery(ContestRegistrationEntity.class)
                        .eq(ContestRegistrationEntity::getUserId, userId))
                .stream().map(ContestRegistrationEntity::getContestId).distinct().toList();
        if (!contestIds.isEmpty()) {
            all.addAll(announcementMapper.selectList(new LambdaQueryWrapper<AnnouncementEntity>()
                    .eq(AnnouncementEntity::getScope, "contest")
                    .eq(AnnouncementEntity::getHidden, false)
                    .in(AnnouncementEntity::getTargetId, contestIds)));
        }
        all.sort(Comparator.comparing(AnnouncementEntity::getCreatedAt,
                Comparator.nullsFirst(Comparator.reverseOrder())));
        // 来源名称（课程名/比赛名）：供工作台公告标记"来自哪个课程/比赛"
        Map<String, String> courseNames = new java.util.HashMap<>();
        if (!courseIds.isEmpty()) {
            courseMapper.selectBatchIds(courseIds).forEach(c ->
                    courseNames.put(String.valueOf(c.getId()), c.getName()));
        }
        Map<String, String> contestNames = new java.util.HashMap<>();
        if (!contestIds.isEmpty()) {
            contestMapper.selectBatchIds(contestIds).forEach(c ->
                    contestNames.put(c.getId(), c.getTitle()));
        }
        long total = all.size();
        long p = Math.max(1, pageNo);
        long ps = Math.min(Math.max(1, pageSize), 50);
        int from = (int) Math.min(total, (p - 1) * ps);
        int to = (int) Math.min(total, from + ps);
        List<Map<String, Object>> items = all.subList(from, to).stream()
                .map(e -> annToMap(e, courseNames.get(e.getTargetId()), contestNames.get(e.getTargetId())))
                .toList();
        return ApiResponse.ok(Map.of("items", items, "total", total, "pageNo", p, "pageSize", ps));
    }

    private Map<String, Object> annToMap(AnnouncementEntity e, String courseName, String contestName) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", e.getId());
        m.put("scope", e.getScope());
        m.put("targetId", e.getTargetId());
        m.put("targetName", "course".equals(e.getScope()) ? courseName
                : "contest".equals(e.getScope()) ? contestName : null);
        m.put("title", e.getTitle());
        m.put("contentMd", e.getContentMd());
        m.put("pinned", Boolean.TRUE.equals(e.getPinned()));
        m.put("hidden", Boolean.TRUE.equals(e.getHidden()));
        m.put("authorId", e.getAuthorId());
        m.put("createdAt", e.getCreatedAt() == null ? null : e.getCreatedAt().toString());
        return m;
    }

    @GetMapping("/api/announcements")
    public ApiResponse<List<Map<String, Object>>> list(@AuthenticationPrincipal AuthPrincipal me, @RequestParam String scope,
                                                       @RequestParam(required = false) String targetId,
                                                       @RequestParam(defaultValue = "false") boolean includeHidden,
                                                       @RequestParam(defaultValue = "1") long pageNo,
                                                       @RequestParam(defaultValue = "20") long pageSize) {
        if (includeHidden && (me == null || !me.can(Capability.PROBLEM_MANAGE_ALL))) {
            throw new ApiException(ErrorCode.FORBIDDEN, "只有超级管理员可以查看隐藏公告");
        }
        return ApiResponse.ok(announcementService.list(scope, targetId, includeHidden, pageNo, pageSize));
    }

    /**
     * 公告详情（通知中心点击公告：展示原始标题/作者/来源名/全文）。
     * 权限：系统公告全站可读；课程公告需课程成员；比赛公告需比赛参与者；隐藏公告仅超管。
     */
    @GetMapping("/api/announcements/{id}")
    public ApiResponse<Map<String, Object>> detail(@AuthenticationPrincipal AuthPrincipal me,
                                                   @PathVariable("id") Long id) {
        if (me == null) throw ApiException.unauthorized();
        AnnouncementEntity e = announcementService.findById(id);
        if (e == null) {
            throw new ApiException(ErrorCode.NOT_FOUND, "公告不存在");
        }
        boolean superAdmin = me.can(Capability.PROBLEM_MANAGE_ALL);
        if (Boolean.TRUE.equals(e.getHidden()) && !superAdmin) {
            throw new ApiException(ErrorCode.NOT_FOUND, "公告不存在或不可见");
        }
        if (!superAdmin) {
            if ("course".equals(e.getScope()) && e.getTargetId() != null) {
                try {
                    Long courseId = Long.valueOf(e.getTargetId());
                    long cnt = courseMemberMapper.selectCount(Wrappers.lambdaQuery(CourseMemberEntity.class)
                            .eq(CourseMemberEntity::getCourseId, courseId)
                            .eq(CourseMemberEntity::getUserId, me.userId()));
                    if (cnt == 0) throw new ApiException(ErrorCode.FORBIDDEN, "仅课程成员可查看该公告");
                } catch (NumberFormatException nfe) {
                    throw new ApiException(ErrorCode.FORBIDDEN, "仅课程成员可查看该公告");
                }
            } else if ("contest".equals(e.getScope()) && e.getTargetId() != null) {
                long cnt = registrationMapper.selectCount(Wrappers.lambdaQuery(ContestRegistrationEntity.class)
                        .eq(ContestRegistrationEntity::getContestId, e.getTargetId())
                        .eq(ContestRegistrationEntity::getUserId, me.userId()));
                if (cnt == 0) throw new ApiException(ErrorCode.FORBIDDEN, "仅比赛参与者可查看该公告");
            }
        }
        String courseName = null;
        String contestName = null;
        if ("course".equals(e.getScope()) && e.getTargetId() != null) {
            try {
                var c = courseMapper.selectById(Long.valueOf(e.getTargetId()));
                courseName = c == null ? null : c.getName();
            } catch (NumberFormatException ignored) {
            }
        } else if ("contest".equals(e.getScope()) && e.getTargetId() != null) {
            var c = contestMapper.selectById(e.getTargetId());
            contestName = c == null ? null : c.getTitle();
        }
        Map<String, Object> m = annToMap(e, courseName, contestName);
        String authorName = null;
        if (e.getAuthorId() != null) {
            UserEntity a = userMapper.selectById(e.getAuthorId());
            if (a != null) {
                authorName = (a.getRealName() == null || a.getRealName().isBlank()) ? a.getUsername() : a.getRealName();
            }
        }
        m.put("authorName", authorName);
        return ApiResponse.ok(m);
    }

    /** 创建公告（超管；课程/比赛公告创建走各自模块） */
    @PostMapping("/api/announcements")
    public ApiResponse<AnnouncementEntity> create(@AuthenticationPrincipal AuthPrincipal me,
                                                  @RequestBody Map<String, Object> body) {
        if (me == null || !me.can(Capability.PROBLEM_MANAGE_ALL)) {
            throw new ApiException(ErrorCode.FORBIDDEN, "只有超级管理员可以发布系统公告");
        }
        String scope = String.valueOf(body.getOrDefault("scope", "system"));
        String targetId = body.get("targetId") == null ? null : String.valueOf(body.get("targetId"));
        String title = String.valueOf(body.getOrDefault("title", ""));
        String contentMd = body.get("contentMd") == null ? null : String.valueOf(body.get("contentMd"));
        boolean pinned = Boolean.parseBoolean(String.valueOf(body.getOrDefault("pinned", false)));
        AnnouncementEntity e = announcementService.create(scope, targetId, title, contentMd, pinned, me.userId());
        // 系统公告发布 → 全站推送站内通知（铃铛/通知中心可见；课程/比赛公告由各自模块推送）
        if ("system".equals(scope)) {
            // 只取 id 列，避免全表实体（含 password_hash 等敏感列）拉进内存
            List<Long> allUserIds = userMapper.selectObjs(
                            com.baomidou.mybatisplus.core.toolkit.Wrappers.<UserEntity>query().select("id"))
                    .stream()
                    .map(o -> o instanceof Number n ? n.longValue() : null)
                    .filter(java.util.Objects::nonNull)
                    .distinct()
                    .toList();
            notificationService.notifyMany(allUserIds, "announce",
                    "系统公告：" + e.getTitle(),
                    contentMd == null ? "" : contentMd,
                    null, "system", String.valueOf(e.getId()), me.userId());
        }
        return ApiResponse.ok(e);
    }

    /** 更新公告（标题/内容/置顶/隐藏，超管） */
    @PatchMapping("/api/announcements/{id}")
    public ApiResponse<AnnouncementEntity> update(@AuthenticationPrincipal AuthPrincipal me,
                                                  @PathVariable("id") Long id,
                                                  @RequestBody Map<String, Object> body) {
        if (me == null || !me.can(Capability.PROBLEM_MANAGE_ALL)) {
            throw new ApiException(ErrorCode.FORBIDDEN, "只有超级管理员可以修改公告");
        }
        return ApiResponse.ok(announcementService.update(id, body));
    }

    @DeleteMapping("/api/announcements/{id}")
    public ApiResponse<Boolean> delete(@AuthenticationPrincipal AuthPrincipal me,
                                       @PathVariable("id") Long id) {
        if (me == null || !me.can(Capability.PROBLEM_MANAGE_ALL)) {
            throw new ApiException(ErrorCode.FORBIDDEN, "只有超级管理员可以删除公告");
        }
        return ApiResponse.ok(announcementService.delete(id));
    }
}
