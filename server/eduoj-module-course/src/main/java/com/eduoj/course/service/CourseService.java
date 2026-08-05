package com.eduoj.course.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.common.security.Capability;
import com.eduoj.course.dto.CourseView;
import com.eduoj.course.entity.CourseEntity;
import com.eduoj.course.entity.CourseMemberEntity;
import com.eduoj.course.mapper.CourseMapper;
import com.eduoj.course.mapper.CourseMemberMapper;
import com.eduoj.user.entity.UserEntity;
import com.eduoj.user.mapper.UserMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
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
    private final UserMapper userMapper;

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

    /**
     * 课程列表（docs/19：服务端分页 + 搜索，业界标准返回 items/total + counts/memberTotal 供管理端）。
     * manageScope=默认 → 我的课程（成员身份）；super → 超管全站；browse → 学生浏览目录（已发布）。
     * keyword 匹配 name/brief；status=all/draft/published/archived 过滤（管理端 tab 用）。
     */
    public CoursePageResult list(AuthPrincipal me, String manageScope, String status, String keyword,
                                 Integer pageNo, Integer pageSize) {
        requireCan(me, Capability.COURSE_READ_JOINED);
        LambdaQueryWrapper<CourseEntity> query = new LambdaQueryWrapper<>();
        if ("browse".equals(manageScope)) {
            query.eq(CourseEntity::getStatus, "published");
        } else if ("super".equals(manageScope)) {
            requireCan(me, Capability.COURSE_MANAGE_ALL);
        } else {
            List<Long> courseIds = myCourseIds(me);
            if (courseIds.isEmpty()) return emptyPage(pageNo, pageSize);
            query.in(CourseEntity::getId, courseIds);
        }
        if (status != null && !status.isBlank() && !"all".equals(status.trim().toLowerCase())) {
            query.eq(CourseEntity::getStatus, status.trim().toLowerCase());
        }
        if (keyword != null && !keyword.isBlank()) {
            String k = keyword.trim();
            query.and(w -> w.like(CourseEntity::getName, k).or().like(CourseEntity::getBrief, k));
        }
        // 排序在 count 之后追加（PG 的 COUNT 不允许带 ORDER BY）
        Long total = courseMapper.selectCount(query);
        query.orderByDesc(CourseEntity::getCreatedAt);
        int page = pageNo == null || pageNo < 1 ? 1 : pageNo;
        int size = pageSize == null || pageSize < 1 ? 20 : Math.min(pageSize, 200);
        query.last("LIMIT " + size + " OFFSET " + Math.max(0, (page - 1) * size));
        List<CourseEntity> courses = courseMapper.selectList(query);
        return new CoursePageResult(toViews(me, courses), total == null ? 0L : total, page, size,
                scopeStatusCounts(me, manageScope), scopeMemberTotal(me, manageScope));
    }

    /** scope 条件下各状态课程数（管理端 tab 计数，不含 status/keyword 过滤） */
    private Map<String, Long> scopeStatusCounts(AuthPrincipal me, String manageScope) {
        LambdaQueryWrapper<CourseEntity> query = new LambdaQueryWrapper<>();
        boolean scoped = false;
        if ("browse".equals(manageScope)) {
            query.eq(CourseEntity::getStatus, "published");
            scoped = true;
        } else if ("super".equals(manageScope)) {
            // 全站：不限定
        } else {
            List<Long> courseIds = myCourseIds(me);
            if (courseIds.isEmpty()) return emptyCounts();
            query.in(CourseEntity::getId, courseIds);
            scoped = true;
        }
        List<CourseEntity> rows = courseMapper.selectList(query.select(CourseEntity::getId, CourseEntity::getStatus));
        Map<String, Long> counts = new HashMap<>();
        for (CourseEntity row : rows) {
            String st = row.getStatus() == null ? "draft" : row.getStatus();
            counts.merge(st, 1L, Long::sum);
        }
        if (!scoped && !"browse".equals(manageScope) && !"super".equals(manageScope)) {
            // my scope 空列表已在上面返回
        }
        counts.putIfAbsent("draft", 0L);
        counts.putIfAbsent("published", 0L);
        counts.putIfAbsent("archived", 0L);
        return counts;
    }

    private Map<String, Long> emptyCounts() {
        Map<String, Long> counts = new HashMap<>();
        counts.put("draft", 0L);
        counts.put("published", 0L);
        counts.put("archived", 0L);
        return counts;
    }

    /** scope 条件下课程成员总数（管理端 metric 卡） */
    private long scopeMemberTotal(AuthPrincipal me, String manageScope) {
        LambdaQueryWrapper<CourseMemberEntity> query = new LambdaQueryWrapper<>();
        if ("browse".equals(manageScope)) {
            return 0L; // 浏览目录不展示成员聚合
        } else if (!"super".equals(manageScope)) {
            List<Long> courseIds = myCourseIds(me);
            if (courseIds.isEmpty()) return 0L;
            query.in(CourseMemberEntity::getCourseId, courseIds);
        }
        Long count = memberMapper.selectCount(query);
        return count == null ? 0L : count;
    }

    /** 搜索候选（docs/19：实时下拉建议）：轻量 Top 8，按 scope 权限过滤，archived 排除 */
    public List<CourseSuggestion> suggest(AuthPrincipal me, String manageScope, String keyword) {
        if (keyword == null || keyword.isBlank()) return List.of();
        requireCan(me, Capability.COURSE_READ_JOINED);
        LambdaQueryWrapper<CourseEntity> query = new LambdaQueryWrapper<>();
        if ("browse".equals(manageScope)) {
            query.eq(CourseEntity::getStatus, "published");
        } else if ("super".equals(manageScope)) {
            requireCan(me, Capability.COURSE_MANAGE_ALL);
        } else {
            List<Long> courseIds = myCourseIds(me);
            if (courseIds.isEmpty()) return List.of();
            query.in(CourseEntity::getId, courseIds);
        }
        String k = keyword.trim();
        query.and(w -> w.like(CourseEntity::getName, k).or().like(CourseEntity::getBrief, k))
                .ne(CourseEntity::getStatus, "archived")
                .last("LIMIT 8");
        return courseMapper.selectList(query).stream()
                .map(c -> new CourseSuggestion(String.valueOf(c.getId()), c.getName(),
                        c.getBrief(), c.getStatus()))
                .toList();
    }

    /** 我加入的课程 id（成员身份） */
    private List<Long> myCourseIds(AuthPrincipal me) {
        if (me == null) throw ApiException.unauthorized();
        return memberMapper.selectList(new LambdaQueryWrapper<CourseMemberEntity>()
                        .eq(CourseMemberEntity::getUserId, me.userId()))
                .stream().map(CourseMemberEntity::getCourseId).toList();
    }

    private CoursePageResult emptyPage(Integer pageNo, Integer pageSize) {
        int page = pageNo == null || pageNo < 1 ? 1 : pageNo;
        int size = pageSize == null || pageSize < 1 ? 20 : Math.min(pageSize, 200);
        return new CoursePageResult(List.of(), 0L, page, size, emptyCounts(), 0L);
    }

    /** 批量视图（docs/19：修原逐课 3 次查询的 N+1） */
    private List<CourseView> toViews(AuthPrincipal me, List<CourseEntity> courses) {
        if (courses.isEmpty()) return List.of();
        List<Long> ids = courses.stream().map(CourseEntity::getId).toList();
        // 我的角色（每课一次查询 → 批量为一次）
        Map<Long, String> myRoles = new HashMap<>();
        if (me != null) {
            memberMapper.selectList(new LambdaQueryWrapper<CourseMemberEntity>()
                            .in(CourseMemberEntity::getCourseId, ids)
                            .eq(CourseMemberEntity::getUserId, me.userId()))
                    .forEach(m -> myRoles.put(m.getCourseId(), m.getRole()));
        }
        // 成员数（group by 一次查询）
        Map<Long, Long> memberCounts = new HashMap<>();
        for (Map<String, Object> row : memberMapper.selectMaps(new QueryWrapper<CourseMemberEntity>()
                .select("course_id", "count(*) AS cnt")
                .in("course_id", ids)
                .groupBy("course_id"))) {
            Object cid = row.get("course_id");
            Object cnt = row.get("cnt");
            if (cid instanceof Number n && cnt instanceof Number c) {
                memberCounts.put(n.longValue(), c.longValue());
            }
        }
        // owner 姓名（批量）
        List<Long> ownerIds = courses.stream().map(CourseEntity::getOwnerId)
                .filter(Objects::nonNull).distinct().toList();
        Map<Long, String> ownerNames = ownerIds.isEmpty() ? Map.of()
                : userMapper.selectBatchIds(ownerIds).stream()
                .collect(Collectors.toMap(UserEntity::getId, UserEntity::getRealName, (a, b) -> a));
        return courses.stream().map(c -> assembleView(me, c,
                me == null ? null : myRoles.get(c.getId()),
                memberCounts.getOrDefault(c.getId(), 0L),
                ownerNames.get(c.getOwnerId()))).toList();
    }

    /** 课程分页结果（与比赛/题目列表接口一致；counts=各状态计数，memberTotal=scope 成员总数，供管理端） */
    public record CoursePageResult(List<CourseView> items, long total, int pageNo, int pageSize,
                                   Map<String, Long> counts, long memberTotal) {
    }

    /** 搜索候选条目 */
    public record CourseSuggestion(String id, String name, String brief, String status) {
    }

    public CourseView get(AuthPrincipal me, Long id) {
        requireCan(me, Capability.COURSE_READ_JOINED);
        CourseEntity c = requireCourse(id);
        // 非成员视角：draft 课程一律 404（未发布不可见）；published 课程可见脱敏信息（无加课码）
        if (!canManage(me, c) && !"published".equals(c.getStatus())) {
            throw new ApiException(ErrorCode.NOT_FOUND, "课程不存在");
        }
        return toView(me, c);
    }

    /** 单条视图（写操作/详情用；列表路径走 toViews 批量） */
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
        return assembleView(me, c, myRole, memberCount, ownerName);
    }

    /** 组装视图（myRole/memberCount/ownerName 由调用方预计算，docs/19 修 N+1） */
    private CourseView assembleView(AuthPrincipal me, CourseEntity c, String myRole, long memberCount, String ownerName) {
        // 加课码仅对成员/管理端可见；browse 目录与非成员一律脱敏，避免枚举课程 id 拿码
        boolean canSeeJoinCode = me != null && (myRole != null || canManage(me, c));
        return new CourseView(String.valueOf(c.getId()), c.getName(), c.getBrief(), c.getDescription(),
                canSeeJoinCode ? c.getJoinCode() : null,
                c.getVisibility() == null ? "private" : c.getVisibility(),
                c.getStatus(), String.valueOf(c.getOwnerId()), ownerName,
                myRole, memberCount, c.getCreatedAt());
    }

    // ── 写操作 ──

    @Transactional
    public CourseView create(AuthPrincipal me, String name, String brief, String description, String visibility) {
        requireCanOrAll(me, Capability.COURSE_CREATE_OWN);
        if (name == null || name.isBlank()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "课程名称不能为空");
        }
        CourseEntity c = new CourseEntity();
        c.setName(name.trim());
        c.setBrief(brief);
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
        if (payload.containsKey("brief")) {
            Object v = payload.get("brief");
            c.setBrief(v == null ? null : String.valueOf(v));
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

    /** 校验加课码并预览课程（只读，不加入）。返回课程信息与我的加入状态，供前端确认后调 join */
    public CourseView previewJoin(AuthPrincipal me, String code) {
        requireCan(me, Capability.COURSE_READ_JOINED);
        if (code == null || code.isBlank()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "加课码不能为空");
        }
        CourseEntity c = courseMapper.selectOne(new LambdaQueryWrapper<CourseEntity>()
                .eq(CourseEntity::getJoinCode, code.trim().toUpperCase()));
        if (c == null) throw new ApiException(ErrorCode.NOT_FOUND, "加课码无效");
        return toView(me, c);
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
