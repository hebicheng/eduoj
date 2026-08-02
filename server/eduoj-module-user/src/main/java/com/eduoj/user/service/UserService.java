package com.eduoj.user.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.common.security.Capability;
import com.eduoj.user.dto.UserCreateResult;
import com.eduoj.user.dto.UserListResult;
import com.eduoj.user.dto.UserView;
import com.eduoj.user.entity.UserEntity;
import com.eduoj.user.mapper.UserMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * 用户管理（05 §5.3/FR-U0301~U0306）：列表 / 创建 / 更新 / 禁用 / 批量导入 / 角色分配。
 * 权限：全部要求超管或管理员能力码（USER_LIST_ALL / USER_CREATE_ALL / USER_UPDATE_ALL /
 * USER_DISABLE_ALL / ROLE_ASSIGN），与前端 SuperUsersPage 契约对齐。
 */
@Service
@RequiredArgsConstructor
public class UserService {

    private static final Set<String> ALLOWED_ROLES = Set.of("USER", "TEACHER", "ADMIN", "SUPER");

    private final UserMapper userMapper;
    private final AuthService authService;
    private final PasswordEncoder passwordEncoder;

    /** 需要登录 + 拥有能力码 */
    private void requireCan(AuthPrincipal me, String capability) {
        if (me == null) throw ApiException.unauthorized();
        if (!me.can(capability)) throw new ApiException(ErrorCode.FORBIDDEN, "无权限执行该操作");
    }

    private UserEntity requireUserEntity(Long id) {
        UserEntity u = userMapper.selectById(id);
        if (u == null) throw new ApiException(ErrorCode.NOT_FOUND, "用户不存在");
        return u;
    }

    /**
     * GET /api/users — 用户管理列表。
     * 支持 keyword（username/realName/email/studentNo 模糊）、role（主角色）、
     * status（active/pending/disabled/locked）筛选 + pageNo/pageSize 分页；
     * 返回角色计数（roleCounts，全量口径）与页头统计（stats：今日新增/待审核）。
     */
    public UserListResult list(AuthPrincipal me, String keyword, String role, String status,
                               Long pageNo, Long pageSize) {
        requireCan(me, Capability.USER_LIST_ALL);

        LambdaQueryWrapper<UserEntity> w = new LambdaQueryWrapper<>();
        if (keyword != null && !keyword.isBlank()) {
            String kw = keyword.trim();
            w.and(q -> q.like(UserEntity::getUsername, kw)
                    .or().like(UserEntity::getRealName, kw)
                    .or().like(UserEntity::getEmail, kw)
                    .or().like(UserEntity::getStudentNo, kw));
        }
        if (role != null && !role.isBlank()) {
            w.apply("roles ->> 0 = {0}", role.trim().toUpperCase());
        }
        if (status != null && !status.isBlank()) {
            w.eq(UserEntity::getStatus, status.trim());
        }

        // 先 count（此时 w 无 orderBy，避免 PG 对 COUNT+ORDER BY 报错）
        long total = defaultZero(userMapper.selectCount(w));
        w.orderByDesc(UserEntity::getId);
        long pn = pageNo == null || pageNo < 1 ? 1 : pageNo;
        long ps = pageSize == null || pageSize < 1 ? 20 : Math.min(pageSize, 500);
        List<UserEntity> rows = userMapper.selectList(w.last("LIMIT " + ps + " OFFSET " + ((pn - 1) * ps)));
        List<UserView> items = rows.stream().map(UserView::from).toList();

        Map<String, Long> roleCounts = new LinkedHashMap<>();
        roleCounts.put("all", defaultZero(userMapper.selectCount(null)));
        for (Map<String, Object> row : userMapper.countByPrimaryRole()) {
            String r = String.valueOf(row.get("role")).toLowerCase();
            roleCounts.put(r, ((Number) row.get("count")).longValue());
        }

        LocalDateTime dayStart = LocalDate.now().atStartOfDay();
        UserListResult.HeaderStats stats = new UserListResult.HeaderStats(
                defaultZero(userMapper.countRegisteredSince(dayStart)),
                defaultZero(userMapper.countPending()));
        return new UserListResult(items, pn, ps, total, roleCounts, stats);
    }

    /** POST /api/users — 创建用户（status=active，角色默认 USER）。返回含初始密码明文（随机时） */
    public UserCreateResult create(AuthPrincipal me, Map<String, Object> payload) {
        requireCan(me, Capability.USER_CREATE_ALL);
        return createUserInternal(me, payload, false);
    }

    /** POST /api/users/import — 批量导入。支持 {names:[...]} 与 {users:[{realName,studentNo,role,email,className,department,password}]} */
    public List<UserCreateResult> importUsers(AuthPrincipal me, Map<String, Object> payload) {
        requireCan(me, Capability.USER_CREATE_ALL);
        List<Map<String, Object>> items = new ArrayList<>();
        if (payload.get("users") instanceof List<?> rawUsers) {
            for (Object o : rawUsers) {
                if (o instanceof Map<?, ?> m) {
                    @SuppressWarnings("unchecked")
                    Map<String, Object> mm = (Map<String, Object>) m;
                    items.add(mm);
                }
            }
        } else if (payload.get("names") instanceof List<?> rawNames) {
            for (Object n : rawNames) items.add(Map.of("realName", String.valueOf(n)));
        }
        if (items.isEmpty()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "导入名单不能为空");
        }
        return items.stream().map(item -> createUserInternal(me, item, true)).toList();
    }

    /** PATCH /api/users/{id} — 更新资料字段（不改 username / roles / 密码） */
    public UserView update(AuthPrincipal me, Long id, Map<String, Object> payload) {
        requireCan(me, Capability.USER_UPDATE_ALL);
        UserEntity u = requireUserEntity(id);
        if (payload.containsKey("realName")) u.setRealName(str(payload, "realName"));
        if (payload.containsKey("handle")) u.setHandle(str(payload, "handle"));
        if (payload.containsKey("email")) u.setEmail(blankToNull(str(payload, "email")));
        if (payload.containsKey("studentNo")) u.setStudentNo(blankToNull(str(payload, "studentNo")));
        if (payload.containsKey("className")) u.setClassName(blankToNull(str(payload, "className")));
        if (payload.containsKey("department")) u.setDepartment(blankToNull(str(payload, "department")));
        userMapper.updateById(u);
        return UserView.from(u);
    }

    /** POST /api/users/{id}/disable — 禁用 / 启用（body: {disabled: boolean}） */
    public UserView setDisabled(AuthPrincipal me, Long id, boolean disabled) {
        requireCan(me, Capability.USER_DISABLE_ALL);
        UserEntity u = requireUserEntity(id);
        if (id.equals(me.userId())) {
            throw new ApiException(ErrorCode.FORBIDDEN, "不能禁用自己");
        }
        if (disabled && u.getRoles() != null && u.getRoles().contains("SUPER")) {
            throw new ApiException(ErrorCode.FORBIDDEN, "不能禁用超级管理员");
        }
        u.setStatus(disabled ? "disabled" : "active");
        userMapper.updateById(u);
        return UserView.from(u);
    }

    /** POST /api/users/{id}/roles — 分配主角色（body: {role: user|teacher|admin|super}） */
    public UserView assignRole(AuthPrincipal me, Long id, String role) {
        requireCan(me, Capability.ROLE_ASSIGN);
        String upper = normalizeRole(role);
        UserEntity u = requireUserEntity(id);
        if (id.equals(me.userId())) {
            throw new ApiException(ErrorCode.FORBIDDEN, "不能修改自己的角色");
        }
        u.setRoles(List.of(upper));
        userMapper.updateById(u);
        return UserView.from(u);
    }

    /** POST /api/users/{id}/reset-password — 重置为随机密码，明文仅返回一次 */
    public Map<String, Object> resetPassword(AuthPrincipal me, Long id) {
        requireCan(me, Capability.USER_UPDATE_ALL);
        UserEntity u = requireUserEntity(id);
        String pwd = randomPassword();
        u.setPasswordHash(passwordEncoder.encode(pwd));
        userMapper.updateById(u);
        return Map.of("id", String.valueOf(id), "username", u.getUsername(), "password", pwd);
    }

    // ── internal ──

    private UserCreateResult createUserInternal(AuthPrincipal me, Map<String, Object> payload, boolean autoUsername) {
        String username = str(payload, "username");
        if ((username == null || username.isBlank()) && !autoUsername) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "用户名不能为空");
        }
        if ((username == null || username.isBlank()) && autoUsername) {
            username = genUsername(str(payload, "realName"));
        }
        String finalUsername = username.trim();
        Long exists = userMapper.selectCount(new LambdaQueryWrapper<UserEntity>()
                .eq(UserEntity::getUsername, finalUsername));
        if (exists != null && exists > 0) {
            if (!autoUsername) {
                throw new ApiException(ErrorCode.CONFLICT, "用户名已存在");
            }
            finalUsername = finalUsername + System.currentTimeMillis() % 100000; // 自动导入冲突时追加后缀
        }

        String roleRaw = str(payload, "role");
        List<String> roles = List.of(roleRaw == null || roleRaw.isBlank() ? "USER" : normalizeRole(roleRaw));
        String realName = str(payload, "realName");
        // 初始密码：显式提供则使用（管理员代设，响应不重复暴露）；否则随机生成并随响应返回明文一次
        String rawPwd = str(payload, "password");
        boolean explicit = rawPwd != null && !rawPwd.isBlank();
        String randomPwd = explicit ? null : randomPassword();

        UserEntity u = new UserEntity();
        u.setUsername(finalUsername);
        u.setRealName(realName == null || realName.isBlank() ? finalUsername : realName.trim());
        u.setHandle(str(payload, "handle"));
        u.setEmail(blankToNull(str(payload, "email")));
        u.setStudentNo(blankToNull(str(payload, "studentNo")));
        u.setClassName(blankToNull(str(payload, "className")));
        u.setDepartment(blankToNull(str(payload, "department")));
        u.setRoles(roles);
        u.setPasswordHash(explicit ? passwordEncoder.encode(rawPwd.trim()) : passwordEncoder.encode(randomPwd));
        u.setStatus("active");
        u.setRating(0);
        u.setSolved(0);
        u.setSubmissions(0);
        u.setRegisteredAt(OffsetDateTime.now());
        userMapper.insert(u);
        return new UserCreateResult(UserView.from(u), randomPwd);
    }

    private static String normalizeRole(String role) {
        String upper = role == null ? "" : role.trim().toUpperCase();
        if (!ALLOWED_ROLES.contains(upper)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "非法角色: " + role);
        }
        return upper;
    }

    private static long defaultZero(Long v) {
        return v == null ? 0L : v;
    }

    private static String str(Map<String, Object> payload, String key) {
        Object v = payload.get(key);
        return v == null ? null : String.valueOf(v);
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    private static String randomPassword() {
        return UUID.randomUUID().toString().replace("-", "").substring(0, 12);
    }

    private static String genUsername(String realName) {
        String base = realName == null || realName.isBlank() ? "user" : realName.trim();
        return base + System.currentTimeMillis() % 100000;
    }
}
