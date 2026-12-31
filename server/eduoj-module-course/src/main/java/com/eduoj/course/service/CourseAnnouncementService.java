package com.eduoj.course.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.common.security.Capability;
import com.eduoj.course.dto.CourseAnnouncementView;
import com.eduoj.course.entity.CourseEntity;
import com.eduoj.course.entity.CourseMemberEntity;
import com.eduoj.course.mapper.CourseMapper;
import com.eduoj.course.mapper.CourseMemberMapper;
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

/**
 * 课程公告（docs/20 统一表）：成员公开、外部不可见；
 * 数据存统一 announcements 表（scope=course），管理权限 = 课程 owner/teacher 或 manage.all（对齐课程模块既有语义）。
 */
@Service
@RequiredArgsConstructor
public class CourseAnnouncementService {

    private final CourseMapper courseMapper;
    private final CourseMemberMapper memberMapper;
    private final UserMapper userMapper;
    private final AnnouncementService announcementService;
    private final NotificationService notificationService;

    // ── 权限 ──

    private CourseEntity mustCourse(Long courseId) {
        CourseEntity c = courseMapper.selectById(courseId);
        if (c == null) throw new ApiException(ErrorCode.NOT_FOUND, "课程不存在");
        return c;
    }

    private CourseMemberEntity memberOf(AuthPrincipal me, Long courseId) {
        if (me == null) return null;
        return memberMapper.selectOne(Wrappers.lambdaQuery(CourseMemberEntity.class)
                .eq(CourseMemberEntity::getCourseId, courseId)
                .eq(CourseMemberEntity::getUserId, me.userId()));
    }

    /** 可读：成员（含 owner/teacher）或 manage.all（超管看全站） */
    private boolean canRead(AuthPrincipal me, Long courseId) {
        if (me == null) return false;
        if (me.can(Capability.COURSE_MANAGE_ALL)) return true;
        return memberOf(me, courseId) != null;
    }

    /** 可管理：课程 owner/teacher 或 manage.all */
    private boolean canManage(AuthPrincipal me, Long courseId) {
        if (me == null) return false;
        if (me.can(Capability.COURSE_MANAGE_ALL)) return true;
        CourseMemberEntity m = memberOf(me, courseId);
        return m != null && (m.getRole().equals("owner") || m.getRole().equals("teacher"));
    }

    private void requireRead(AuthPrincipal me, Long courseId) {
        if (!canRead(me, courseId)) throw new ApiException(ErrorCode.NOT_FOUND, "课程不存在");
    }

    private void requireManage(AuthPrincipal me, Long courseId) {
        if (!canManage(me, courseId)) throw new ApiException(ErrorCode.FORBIDDEN, "无权管理该课程");
    }

    /** 归属校验：公告必须属于该课程，否则 404 */
    private AnnouncementEntity requireOwned(Long courseId, String announcementId) {
        AnnouncementEntity e = announcementService.findById(parseId(announcementId));
        if (e == null || !"course".equals(e.getScope())
                || !String.valueOf(courseId).equals(e.getTargetId())) {
            throw new ApiException(ErrorCode.NOT_FOUND, "公告不存在");
        }
        return e;
    }

    private static Long parseId(String announcementId) {
        try {
            return Long.valueOf(announcementId);
        } catch (NumberFormatException e) {
            throw new ApiException(ErrorCode.NOT_FOUND, "公告不存在");
        }
    }

    // ── 查询 ──

    public List<CourseAnnouncementView> list(AuthPrincipal me, Long courseId) {
        CourseEntity course = mustCourse(courseId);
        requireRead(me, courseId);
        boolean manager = canManage(me, courseId);
        if (!manager && (Boolean.TRUE.equals(course.getHidden()) || "draft".equals(course.getStatus()))) {
            throw ApiException.notFound("课程不存在");
        }
        List<AnnouncementEntity> rows = announcementService.listAll("course", String.valueOf(courseId), manager);
        Map<Long, UserEntity> users = loadAuthors(rows.stream()
                .map(AnnouncementEntity::getAuthorId).filter(Objects::nonNull).toList());
        return rows.stream().map(r -> toView(r, users.get(r.getAuthorId()))).toList();
    }

    // ── 写操作 ──

    @Transactional
    public CourseAnnouncementView create(AuthPrincipal me, Long courseId, Map<String, Object> body) {
        if (me == null) throw ApiException.unauthorized();
        mustCourse(courseId);
        requireManage(me, courseId);
        String title = str(body.get("title"));
        String content = firstStr(body, "contentMd", "content", "body");
        if (title == null || title.isBlank()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "公告标题不能为空");
        }
        AnnouncementEntity e = announcementService.create("course", String.valueOf(courseId),
                title.trim(), content == null ? "" : content,
                bool(body.get("pinned")), me.userId());
        // 公告订阅推送：通知课程学生；title 带课程名便于通知中心识别来源，bizId=公告 id（与系统/比赛公告一致）
        List<Long> studentIds = memberMapper.selectList(new LambdaQueryWrapper<CourseMemberEntity>()
                        .eq(CourseMemberEntity::getCourseId, courseId)
                        .eq(CourseMemberEntity::getRole, "student"))
                .stream().map(CourseMemberEntity::getUserId).distinct().toList();
        CourseEntity course = mustCourse(courseId);
        notificationService.notifyMany(studentIds, "announce",
                "课程公告 · " + course.getName() + "：" + e.getTitle(),
                e.getContentMd(), "/course/" + courseId, "course", String.valueOf(e.getId()), me.userId());
        return toView(e, userMapper.selectById(me.userId()));
    }

    @Transactional
    public CourseAnnouncementView update(AuthPrincipal me, Long courseId, String announcementId, Map<String, Object> body) {
        mustCourse(courseId);
        requireManage(me, courseId);
        AnnouncementEntity e = requireOwned(courseId, announcementId);
        AnnouncementEntity updated = announcementService.update(e.getId(), body);
        return toView(updated, userMapper.selectById(updated.getAuthorId()));
    }

    @Transactional
    public void delete(AuthPrincipal me, Long courseId, String announcementId) {
        mustCourse(courseId);
        requireManage(me, courseId);
        AnnouncementEntity e = requireOwned(courseId, announcementId);
        announcementService.delete(e.getId());
    }

    // ── helpers ──

    private Map<Long, UserEntity> loadAuthors(List<Long> ids) {
        if (ids.isEmpty()) return Map.of();
        return userMapper.selectBatchIds(ids).stream()
                .collect(java.util.stream.Collectors.toMap(UserEntity::getId, u -> u, (a, b) -> a));
    }

    private CourseAnnouncementView toView(AnnouncementEntity e, UserEntity author) {
        return CourseAnnouncementView.builder()
                .id(String.valueOf(e.getId()))
                .courseId(e.getTargetId())
                .authorId(e.getAuthorId() == null ? null : String.valueOf(e.getAuthorId()))
                .authorName(author == null ? null : (author.getRealName() != null && !author.getRealName().isBlank() ? author.getRealName() : author.getUsername()))
                .authorAvatar(author == null ? null : author.getAvatarText())
                .title(e.getTitle())
                .contentMd(e.getContentMd())
                .pinned(Boolean.TRUE.equals(e.getPinned()))
                .hidden(Boolean.TRUE.equals(e.getHidden()))
                .createdAt(e.getCreatedAt() == null ? null : e.getCreatedAt().toString())
                .updatedAt(e.getUpdatedAt() == null ? null : e.getUpdatedAt().toString())
                .build();
    }

    private static String str(Object v) {
        return v == null ? null : String.valueOf(v);
    }

    private static String firstStr(Map<String, Object> body, String... keys) {
        for (String k : keys) {
            Object v = body.get(k);
            if (v != null) return String.valueOf(v);
        }
        return null;
    }

    private static boolean bool(Object v) {
        return v != null && Boolean.parseBoolean(String.valueOf(v));
    }
}
