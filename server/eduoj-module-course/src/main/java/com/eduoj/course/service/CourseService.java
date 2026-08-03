package com.eduoj.course.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.common.security.Capability;
import com.eduoj.course.dto.CourseView;
import com.eduoj.course.entity.CourseEntity;
import com.eduoj.course.entity.CourseMemberEntity;
import com.eduoj.course.mapper.CourseMapper;
import com.eduoj.course.mapper.CourseMemberMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

/**
 * 课程教学容器（docs/04 v2.0）：课程 CRUD / 加课码加入 / 成员管理。
 * 权限：own 系挂教师，manage.all 挂超管（2026-08-03 定：管理员不默认管课程域）。
 */
@Service
@RequiredArgsConstructor
public class CourseService {

    private static final Set<String> COURSE_STATUS = Set.of("draft", "published", "archived");
    private static final Set<String> MEMBER_ROLES = Set.of("owner", "teacher", "student");

    private final CourseMapper courseMapper;
    private final CourseMemberMapper memberMapper;

    // ── 权限助手 ──

    private void requireCan(AuthPrincipal me, String capability) {
        if (me == null) throw ApiException.unauthorized();
        if (!me.can(capability)) throw new ApiException(ErrorCode.FORBIDDEN, "无权限执行该操作");
    }

    private CourseEntity requireCourse(Long id) {
        CourseEntity c = courseMapper.selectById(id);
        if (c == null) throw new ApiException(ErrorCode.NOT_FOUND, "课程不存在");
        return c;
    }

    /** 写操作权限：own 系（教师）或 manage.all（超管） */
    private void requireCanOrAll(AuthPrincipal me, String capability) {
        if (me == null || (!me.can(capability) && !me.can(Capability.COURSE_MANAGE_ALL))) {
            throw new ApiException(ErrorCode.FORBIDDEN, "无权限执行该操作");
        }
    }

    /** 课程管理权限：manage.all（超管）或本课程的 owner/teacher */
    private boolean canManage(AuthPrincipal me, CourseEntity c) {
        if (me == null) return false;
        if (me.can(Capability.COURSE_MANAGE_ALL)) return true;
        CourseMemberEntity m = memberMapper.selectOne(new LambdaQueryWrapper<CourseMemberEntity>()
                .eq(CourseMemberEntity::getCourseId, c.getId())
                .eq(CourseMemberEntity::getUserId, me.userId()));
        return m != null && (m.getRole().equals("owner") || m.getRole().equals("teacher"));
    }

    private void requireManage(AuthPrincipal me, CourseEntity c) {
        if (!canManage(me, c)) throw new ApiException(ErrorCode.FORBIDDEN, "无权管理该课程");
    }

    // ── 查询 ──

    /** 我的课程（成员身份）；manageScope=super 时超管看全站 */
    public List<CourseView> list(AuthPrincipal me, String manageScope) {
        requireCan(me, Capability.COURSE_READ_JOINED);
        List<CourseEntity> courses;
        if ("super".equals(manageScope)) {
            requireCan(me, Capability.COURSE_MANAGE_ALL);
            courses = courseMapper.selectList(new LambdaQueryWrapper<CourseEntity>()
                    .orderByDesc(CourseEntity::getCreatedAt));
        } else {
            List<Long> courseIds = memberMapper.selectList(new LambdaQueryWrapper<CourseMemberEntity>()
                            .eq(CourseMemberEntity::getUserId, me.userId()))
                    .stream().map(CourseMemberEntity::getCourseId).toList();
            if (courseIds.isEmpty()) return List.of();
            courses = courseMapper.selectList(new LambdaQueryWrapper<CourseEntity>()
                    .in(CourseEntity::getId, courseIds)
                    .orderByDesc(CourseEntity::getCreatedAt));
        }
        return courses.stream().map(c -> toView(me, c)).toList();
    }

    public CourseView get(AuthPrincipal me, Long id) {
        requireCan(me, Capability.COURSE_READ_JOINED);
        return toView(me, requireCourse(id));
    }

    private CourseView toView(AuthPrincipal me, CourseEntity c) {
        String myRole = null;
        if (me != null) {
            CourseMemberEntity m = memberMapper.selectOne(new LambdaQueryWrapper<CourseMemberEntity>()
                    .eq(CourseMemberEntity::getCourseId, c.getId())
                    .eq(CourseMemberEntity::getUserId, me.userId()));
            if (m != null) myRole = m.getRole();
        }
        long memberCount = defaultZero(memberMapper.selectCount(new LambdaQueryWrapper<CourseMemberEntity>()
                .eq(CourseMemberEntity::getCourseId, c.getId())));
        String ownerName = c.getOwnerId() == null ? null : courseMapper.findUserName(c.getOwnerId());
        return new CourseView(String.valueOf(c.getId()), c.getName(), c.getDescription(),
                c.getJoinCode(), c.getVisibility() == null ? "private" : c.getVisibility(),
                c.getStatus(), String.valueOf(c.getOwnerId()), ownerName,
                myRole, memberCount, c.getCreatedAt());
    }

    // ── 写操作 ──

    @Transactional
    public CourseView create(AuthPrincipal me, String name, String description, String visibility) {
        requireCanOrAll(me, Capability.COURSE_CREATE_OWN);
        if (name == null || name.isBlank()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "课程名称不能为空");
        }
        CourseEntity c = new CourseEntity();
        c.setName(name.trim());
        c.setDescription(description);
        c.setJoinCode(genJoinCode());
        c.setVisibility("public".equals(visibility) ? "public" : "private");
        c.setStatus("draft");
        c.setOwnerId(me.userId());
        c.setCreatedAt(OffsetDateTime.now());
        c.setUpdatedAt(c.getCreatedAt());
        courseMapper.insert(c);

        CourseMemberEntity owner = new CourseMemberEntity();
        owner.setCourseId(c.getId());
        owner.setUserId(me.userId());
        owner.setRole("owner");
        owner.setJoinedAt(c.getCreatedAt());
        memberMapper.insert(owner);
        return toView(me, c);
    }

    public CourseView update(AuthPrincipal me, Long id, Map<String, Object> payload) {
        requireCanOrAll(me, Capability.COURSE_UPDATE_OWN);
        CourseEntity c = requireCourse(id);
        requireManage(me, c);
        if (payload.containsKey("name") && payload.get("name") != null) {
            String name = String.valueOf(payload.get("name")).trim();
            if (name.isBlank()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "课程名称不能为空");
            c.setName(name);
        }
        if (payload.containsKey("description")) {
            Object v = payload.get("description");
            c.setDescription(v == null ? null : String.valueOf(v));
        }
        c.setUpdatedAt(OffsetDateTime.now());
        courseMapper.updateById(c);
        return toView(me, c);
    }

    public CourseView publish(AuthPrincipal me, Long id) {
        requireCanOrAll(me, Capability.COURSE_UPDATE_OWN);
        CourseEntity c = requireCourse(id);
        requireManage(me, c);
        c.setStatus("published");
        c.setUpdatedAt(OffsetDateTime.now());
        courseMapper.updateById(c);
        return toView(me, c);
    }

    public CourseView archive(AuthPrincipal me, Long id) {
        requireCanOrAll(me, Capability.COURSE_UPDATE_OWN);
        CourseEntity c = requireCourse(id);
        requireManage(me, c);
        c.setStatus("archived");
        c.setUpdatedAt(OffsetDateTime.now());
        courseMapper.updateById(c);
        return toView(me, c);
    }

    /** 凭加课码加入（private 课程；对齐比赛口令语义） */
    @Transactional
    public CourseView join(AuthPrincipal me, String code) {
        requireCan(me, Capability.COURSE_READ_JOINED);
        if (code == null || code.isBlank()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "加课码不能为空");
        }
        CourseEntity c = courseMapper.selectOne(new LambdaQueryWrapper<CourseEntity>()
                .eq(CourseEntity::getJoinCode, code.trim().toUpperCase()));
        if (c == null) throw new ApiException(ErrorCode.NOT_FOUND, "加课码无效");
        return doJoin(me, c);
    }

    /** 按课程加入：public 直接加入（等价比赛公开），private 需凭加课码 */
    @Transactional
    public CourseView joinById(AuthPrincipal me, Long id, String code) {
        requireCan(me, Capability.COURSE_READ_JOINED);
        CourseEntity c = requireCourse(id);
        boolean isPublic = "public".equals(c.getVisibility() == null ? "private" : c.getVisibility());
        if (!isPublic) {
            if (code == null || code.isBlank() || !code.trim().toUpperCase().equals(c.getJoinCode())) {
                throw new ApiException(ErrorCode.FORBIDDEN, "加课码不正确");
            }
        }
        return doJoin(me, c);
    }

    private CourseView doJoin(AuthPrincipal me, CourseEntity c) {
        if (!"published".equals(c.getStatus())) {
            throw new ApiException(ErrorCode.FORBIDDEN, "课程未开放加入");
        }
        Long exists = memberMapper.selectCount(new LambdaQueryWrapper<CourseMemberEntity>()
                .eq(CourseMemberEntity::getCourseId, c.getId())
                .eq(CourseMemberEntity::getUserId, me.userId()));
        if (exists != null && exists > 0) {
            throw new ApiException(ErrorCode.CONFLICT, "已在该课程中");
        }
        CourseMemberEntity m = new CourseMemberEntity();
        m.setCourseId(c.getId());
        m.setUserId(me.userId());
        m.setRole("student");
        m.setJoinedAt(OffsetDateTime.now());
        memberMapper.insert(m);
        return toView(me, c);
    }

    /** 成员列表（教师/超管） */
    public List<Map<String, Object>> members(AuthPrincipal me, Long id) {
        requireCanOrAll(me, Capability.COURSE_STUDENT_LIST_OWN);
        CourseEntity c = requireCourse(id);
        requireManage(me, c);
        List<CourseMemberEntity> rows = memberMapper.selectList(new LambdaQueryWrapper<CourseMemberEntity>()
                .eq(CourseMemberEntity::getCourseId, id)
                .orderByAsc(CourseMemberEntity::getRole)
                .orderByAsc(CourseMemberEntity::getId));
        return rows.stream().map(m -> {
            Map<String, Object> out = new java.util.HashMap<>();
            out.put("userId", String.valueOf(m.getUserId()));
            out.put("role", m.getRole());
            out.put("joinedAt", m.getJoinedAt());
            out.put("realName", courseMapper.findUserName(m.getUserId()));
            return out;
        }).toList();
    }

    /** 移除成员（教师/超管；owner 不可被移除） */
    public void removeMember(AuthPrincipal me, Long id, Long userId) {
        requireCanOrAll(me, Capability.COURSE_STUDENT_REMOVE_OWN);
        CourseEntity c = requireCourse(id);
        requireManage(me, c);
        CourseMemberEntity m = memberMapper.selectOne(new LambdaQueryWrapper<CourseMemberEntity>()
                .eq(CourseMemberEntity::getCourseId, id)
                .eq(CourseMemberEntity::getUserId, userId));
        if (m == null) throw new ApiException(ErrorCode.NOT_FOUND, "成员不存在");
        if ("owner".equals(m.getRole())) {
            throw new ApiException(ErrorCode.FORBIDDEN, "不能移除课程创建者");
        }
        memberMapper.deleteById(m.getId());
    }

    // ── helpers ──

    private static String genJoinCode() {
        return UUID.randomUUID().toString().replace("-", "")
                .substring(0, 6).toUpperCase();
    }

    private static long defaultZero(Long v) {
        return v == null ? 0L : v;
    }
}
