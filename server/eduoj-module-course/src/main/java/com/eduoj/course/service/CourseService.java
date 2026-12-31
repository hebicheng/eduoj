package com.eduoj.course.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.common.security.Capability;
import com.eduoj.course.dto.CourseCoverView;
import com.eduoj.course.dto.CourseView;
import com.eduoj.course.entity.CourseCoverEntity;
import com.eduoj.course.entity.CourseEntity;
import com.eduoj.course.entity.CourseMemberEntity;
import com.eduoj.course.mapper.CourseCoverMapper;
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
    private final CourseCoverMapper courseCoverMapper;
    private final com.eduoj.infra.storage.ImageStorage storageService;
    private final com.eduoj.favorite.service.FavoriteService favoriteService;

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
        // 浏览目录（browse）匿名可访问：仅公开已发布课程，不暴露成员/管理数据
        boolean browse = "browse".equals(manageScope);
        if (!browse) {
            requireCan(me, Capability.COURSE_READ_JOINED);
        }
        LambdaQueryWrapper<CourseEntity> query = new LambdaQueryWrapper<>();
        if ("browse".equals(manageScope)) {
            query.eq(CourseEntity::getStatus, "published")
                    .eq(CourseEntity::getHidden, false);
        } else if ("super".equals(manageScope)) {
            requireCan(me, Capability.COURSE_MANAGE_ALL);
        } else {
            List<Long> courseIds = myCourseIds(me);
            if (courseIds.isEmpty()) return emptyPage(pageNo, pageSize);
            query.in(CourseEntity::getId, courseIds);
            // 隐藏课程仅对管理该课程的成员（owner/teacher）可见；学生视角一律过滤。
            // 注意：manageIds 为空时不能生成 `IN ()`（MyBatis-Plus 会拼非法 SQL），需走纯 eq 分支
            List<Long> manageIds = myManageCourseIds(me);
            if (manageIds.isEmpty()) {
                query.eq(CourseEntity::getHidden, false).ne(CourseEntity::getStatus, "draft");
            } else {
                query.and(w -> w.nested(v -> v.eq(CourseEntity::getHidden, false).ne(CourseEntity::getStatus, "draft"))
                        .or().in(CourseEntity::getId, manageIds));
            }
        }
        if (status != null && !status.isBlank() && !"all".equals(status.trim().toLowerCase())) {
            query.eq(CourseEntity::getStatus, status.trim().toLowerCase());
        } else {
            // "全部"排除已归档：归档独立在 archived tab 展示（与比赛列表 list 行为一致）
            query.ne(CourseEntity::getStatus, "archived");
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

    /** scope 条件下各状态课程数（管理端 tab 计数，不含 status/keyword 过滤）。过滤条件与 list 完全一致，保证计数与列表条目同口径 */
    private Map<String, Long> scopeStatusCounts(AuthPrincipal me, String manageScope) {
        LambdaQueryWrapper<CourseEntity> query = new LambdaQueryWrapper<>();
        if ("browse".equals(manageScope)) {
            // 与 list 的 browse 一致：仅公开已发布课程
            query.eq(CourseEntity::getStatus, "published")
                    .eq(CourseEntity::getHidden, false);
        } else if ("super".equals(manageScope)) {
            // 全站：不限定
        } else {
            List<Long> courseIds = myCourseIds(me);
            if (courseIds.isEmpty()) return emptyCounts();
            query.in(CourseEntity::getId, courseIds);
            // 与 list 一致：隐藏课程仅对管理该课程的成员（owner/teacher）可见，学生视角一律过滤
            List<Long> manageIds = myManageCourseIds(me);
            if (manageIds.isEmpty()) {
                query.eq(CourseEntity::getHidden, false).ne(CourseEntity::getStatus, "draft");
            } else {
                query.and(w -> w.nested(v -> v.eq(CourseEntity::getHidden, false).ne(CourseEntity::getStatus, "draft"))
                        .or().in(CourseEntity::getId, manageIds));
            }
        }
        List<CourseEntity> rows = courseMapper.selectList(query.select(CourseEntity::getId, CourseEntity::getStatus));
        Map<String, Long> counts = new HashMap<>();
        for (CourseEntity row : rows) {
            String st = row.getStatus() == null ? "draft" : row.getStatus();
            counts.merge(st, 1L, Long::sum);
        }
        counts.putIfAbsent("draft", 0L);
        counts.putIfAbsent("published", 0L);
        counts.putIfAbsent("archived", 0L);
        // "全部" = 非归档总数（归档独立在 archived tab，与 list 的 status=all 排除 archived 一致），
        // 由各状态之和减归档得到，新增状态也自动计入，避免前端硬编码求和口径。
        long archivedCnt = counts.getOrDefault("archived", 0L);
        long allCnt = counts.values().stream().mapToLong(Long::longValue).sum() - archivedCnt;
        counts.put("all", allCnt);
        return counts;
    }

    private Map<String, Long> emptyCounts() {
        Map<String, Long> counts = new HashMap<>();
        counts.put("all", 0L);
        counts.put("draft", 0L);
        counts.put("published", 0L);
        counts.put("archived", 0L);
        return counts;
    }

    /** scope 条件下课程成员总数（管理端 metric 卡） */
    private long scopeMemberTotal(AuthPrincipal me, String manageScope) {
        if ("browse".equals(manageScope)) {
            return 0L; // 浏览目录不展示成员聚合
        }
        QueryWrapper<CourseMemberEntity> query = new QueryWrapper<>();
        if (!"super".equals(manageScope)) {
            List<Long> courseIds = myCourseIds(me);
            if (courseIds.isEmpty()) return 0L;
            query.in("course_id", courseIds);
        }
        // 学生总数仅统计 role=student（教师/创建者不计入）；按 userId 去重，
        // 同一学生可加入同一教师的多门课程，不能重复计数（全站端同理去重）。
        query.select("COUNT(DISTINCT user_id) AS cnt").eq("role", "student")
                .exists("SELECT 1 FROM courses c WHERE c.id=course_members.course_id AND c.status <> 'archived'");
        if (!"super".equals(manageScope)) {
            query.exists("SELECT 1 FROM courses c WHERE c.id=course_members.course_id AND "
                    + "((NOT c.hidden AND c.status='published') OR EXISTS (SELECT 1 FROM course_members m "
                    + "WHERE m.course_id=c.id AND m.user_id={0} AND m.role IN ('owner','teacher')))", me.userId());
        }
        List<Map<String, Object>> maps = memberMapper.selectMaps(query);
        if (maps.isEmpty()) return 0L;
        Object v = maps.get(0).get("cnt");
        return v instanceof Number n ? n.longValue() : 0L;
    }

    /** 搜索候选（docs/19：实时下拉建议）：轻量 Top 8，按 scope 权限过滤，archived 排除 */
    public List<CourseSuggestion> suggest(AuthPrincipal me, String manageScope, String keyword) {
        if (keyword == null || keyword.isBlank()) return List.of();
        // 浏览目录搜索建议匿名可用（仅公开已发布课程）
        boolean browse = "browse".equals(manageScope);
        if (!browse) requireCan(me, Capability.COURSE_READ_JOINED);
        LambdaQueryWrapper<CourseEntity> query = new LambdaQueryWrapper<>();
        if ("browse".equals(manageScope)) {
            query.eq(CourseEntity::getStatus, "published")
                    .eq(CourseEntity::getHidden, false);
        } else if ("super".equals(manageScope)) {
            requireCan(me, Capability.COURSE_MANAGE_ALL);
        } else {
            List<Long> courseIds = myCourseIds(me);
            if (courseIds.isEmpty()) return List.of();
            query.in(CourseEntity::getId, courseIds);
            // 隐藏课程仅对管理该课程的成员可见（学生搜索不到隐藏课）；manageIds 为空走纯 eq 分支避免 `IN ()`
            List<Long> manageIds = myManageCourseIds(me);
            if (manageIds.isEmpty()) {
                query.eq(CourseEntity::getHidden, false).ne(CourseEntity::getStatus, "draft");
            } else {
                query.and(w -> w.nested(v -> v.eq(CourseEntity::getHidden, false).ne(CourseEntity::getStatus, "draft"))
                        .or().in(CourseEntity::getId, manageIds));
            }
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

    /** 我管理的课程 id（owner/teacher 成员；隐藏课程对这些成员仍可见） */
    private List<Long> myManageCourseIds(AuthPrincipal me) {
        if (me == null) return List.of();
        return memberMapper.selectList(new LambdaQueryWrapper<CourseMemberEntity>()
                        .eq(CourseMemberEntity::getUserId, me.userId())
                        .in(CourseMemberEntity::getRole, List.of("owner", "teacher")))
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
        // 成员数（group by 一次查询；仅统计学生，教师/创建者不计入学生数）
        Map<Long, Long> memberCounts = new HashMap<>();
        for (Map<String, Object> row : memberMapper.selectMaps(new QueryWrapper<CourseMemberEntity>()
                .select("course_id", "count(*) AS cnt")
                .in("course_id", ids)
                .eq("role", "student")
                .groupBy("course_id"))) {
            Object cid = row.get("course_id");
            Object cnt = row.get("cnt");
            if (cid instanceof Number n && cnt instanceof Number c) {
                memberCounts.put(n.longValue(), c.longValue());
            }
        }
        // owner 姓名（批量；姓名空回退用户名，与单条 findUserName 兜底口径一致）
        List<Long> ownerIds = courses.stream().map(CourseEntity::getOwnerId)
                .filter(Objects::nonNull).distinct().toList();
        Map<Long, String> ownerNames = ownerIds.isEmpty() ? Map.of()
                : userMapper.selectBatchIds(ownerIds).stream()
                .collect(Collectors.toMap(UserEntity::getId, u -> {
                    String name = u.getRealName();
                    return name == null || name.isBlank() ? u.getUsername() : name;
                }, (a, b) -> a));
        Set<String> favIds = me == null ? Set.of() : favoriteService.favoritedIds(me.userId(), "course",
                ids.stream().map(String::valueOf).toList());
        return courses.stream().map(c -> assembleView(me, c,
                me == null ? null : myRoles.get(c.getId()),
                memberCounts.getOrDefault(c.getId(), 0L),
                ownerNames.get(c.getOwnerId()),
                favIds.contains(String.valueOf(c.getId())))).toList();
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
        // 非成员视角：draft 课程一律 404（未发布不可见）；published 课程可见脱敏信息（无加课码）；
        // archived 课程只读可见（归档语义：学生仍可查看，不可加入——join 已校验 published）；
        // hidden 课程学生端不可见（管理端可见）
        if (!canManage(me, c)
                && (Boolean.TRUE.equals(c.getHidden())
                || (!"published".equals(c.getStatus()) && !"archived".equals(c.getStatus())))) {
            throw new ApiException(ErrorCode.NOT_FOUND, "课程不存在");
        }
        return toView(me, c);
    }

    /** 按 id 批量取课程视图（我的收藏页用；含 favorited 状态） */
    public List<CourseView> listByIds(AuthPrincipal me, List<Long> ids) {
        if (ids == null || ids.isEmpty()) return List.of();
        List<CourseEntity> courses = courseMapper.selectBatchIds(ids);
        return toViews(me, courses);
    }

    /** 单条视图（写操作/详情用；列表路径走 toViews 批量） */
    private CourseView toView(AuthPrincipal me, CourseEntity c) {        String myRole = null;
        if (me != null) {
            CourseMemberEntity m = memberMapper.selectOne(new LambdaQueryWrapper<CourseMemberEntity>()
                    .eq(CourseMemberEntity::getCourseId, c.getId())
                    .eq(CourseMemberEntity::getUserId, me.userId()));
            if (m != null) myRole = m.getRole();
        }
        long memberCount = defaultZero(memberMapper.selectCount(new LambdaQueryWrapper<CourseMemberEntity>()
                .eq(CourseMemberEntity::getCourseId, c.getId())
                .eq(CourseMemberEntity::getRole, "student")));
        String ownerName = c.getOwnerId() == null ? null : courseMapper.findUserName(c.getOwnerId());
        return assembleView(me, c, myRole, memberCount, ownerName,
                me != null && favoriteService.isFavorite(me.userId(), "course", String.valueOf(c.getId())));
    }

    /** 组装视图（myRole/memberCount/ownerName 由调用方预计算，docs/19 修 N+1） */
    private CourseView assembleView(AuthPrincipal me, CourseEntity c, String myRole, long memberCount, String ownerName, Boolean favorited) {        // 加课码仅对成员/管理端可见；browse 目录与非成员一律脱敏，避免枚举课程 id 拿码
        boolean canSeeJoinCode = me != null && (myRole != null || canManage(me, c));
        return new CourseView(String.valueOf(c.getId()), c.getName(), c.getBrief(), c.getDescription(),
                canSeeJoinCode ? c.getJoinCode() : null,
                c.getVisibility() == null ? "private" : c.getVisibility(),
                c.getStatus(), c.getCoverUrl(), Boolean.TRUE.equals(c.getHidden()), String.valueOf(c.getOwnerId()), ownerName,
                myRole, memberCount, c.getCreatedAt(), Boolean.TRUE.equals(favorited));
    }

    // ── 写操作 ──

    @Transactional
    public CourseView create(AuthPrincipal me, String name, String brief, String description, String visibility,
                             String coverUrl) {
        requireCanOrAll(me, Capability.COURSE_CREATE_OWN);
        if (name == null || name.isBlank()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "课程名称不能为空");
        }
        CourseEntity c = new CourseEntity();
        c.setName(name.trim());
        c.setBrief(brief);
        c.setDescription(description);
        c.setCoverUrl(coverUrl == null || coverUrl.isBlank() ? null : coverUrl.trim());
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
        // 加入方式（visibility）发布后也可修改（前端「我的课程」编辑页已放开）：
        // public=公开加入，private=加课码加入；joinCode 创建时已生成，切换 private 无需新码
        if (payload.containsKey("visibility")) {
            Object v = payload.get("visibility");
            String vis = v == null ? null : String.valueOf(v).trim();
            if (vis != null && !vis.isEmpty()) {
                if (!"public".equals(vis) && !"private".equals(vis)) {
                    throw new ApiException(ErrorCode.VALIDATION_FAILED, "加入方式只能是 public 或 private");
                }
                c.setVisibility(vis);
            }
        }
        // 对学生隐藏（已发布但对学生端列表/详情不可见；管理端仍可见可操作）
        if (payload.containsKey("hidden")) {
            c.setHidden(Boolean.parseBoolean(String.valueOf(payload.get("hidden"))));
        }
        // 课程封面（URL 来自 COS course-cover 目录；空串视为清除封面）
        if (payload.containsKey("coverUrl")) {
            Object v = payload.get("coverUrl");
            String cover = v == null ? null : String.valueOf(v).trim();
            c.setCoverUrl(cover == null || cover.isEmpty() ? null : cover);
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
            out.put("username", courseMapper.findUsername(m.getUserId()));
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

    // ── 课程封面池（全站共享：上传过的封面任何课程可选） ──

    /** 封面池列表（按上传时间倒序，前端缩略图网格展示） */
    public List<CourseCoverView> listCovers() {
        return courseCoverMapper.selectList(new LambdaQueryWrapper<CourseCoverEntity>()
                        .orderByDesc(CourseCoverEntity::getCreatedAt)
                        .last("LIMIT 200"))
                .stream().map(c -> new CourseCoverView(c.getUrl(), c.getUploaderId(),
                        c.getCreatedAt() == null ? null : c.getCreatedAt().toString())).toList();
    }

    /** 上传封面并入池（登录即可；COS course-cover 目录 ≤5MB） */
    public CourseCoverView addCover(AuthPrincipal me, byte[] data, String contentType) {
        if (me == null) throw ApiException.unauthorized();
        String url = storageService.upload(data, contentType, "course-cover");
        CourseCoverEntity c = new CourseCoverEntity();
        c.setUrl(url);
        c.setUploaderId(me.userId());
        c.setCreatedAt(OffsetDateTime.now());
        courseCoverMapper.insert(c);
        return new CourseCoverView(url, me.userId(), c.getCreatedAt().toString());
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
