package com.eduoj.user.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.common.security.Capability;
import com.eduoj.user.dto.ImportResult;
import com.eduoj.user.dto.UserListResult;
import com.eduoj.user.dto.UserListRow;
import com.eduoj.user.dto.UserView;
import com.eduoj.user.entity.UserEntity;
import com.eduoj.user.mapper.UserMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * 用户管理（05 §5.3/FR-U0301~U0306）：列表 / 创建 / 更新 / 禁用 / 批量导入 / 角色分配。
 * 权限：仅超管（USER_LIST_ALL / USER_CREATE_ALL / USER_UPDATE_ALL / USER_DISABLE_ALL / ROLE_ASSIGN，
 * 管理员模板不含，与前端 SuperUsersPage 契约对齐）。
 */
@Service
@RequiredArgsConstructor
public class UserService {

    private static final Set<String> ALLOWED_ROLES = Set.of("USER", "TEACHER", "ADMIN", "SUPER");

    private final UserMapper userMapper;
    private final com.eduoj.user.mapper.UserStatsMapper userStatsMapper;
    private final AuthService authService;
    private final PasswordEncoder passwordEncoder;
    private final TokenService tokenService;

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
        List<UserListRow> items = rows.stream().map(UserListRow::from).toList();

        Map<String, Long> roleCounts = new LinkedHashMap<>();
        roleCounts.put("all", defaultZero(userMapper.selectCount(null)));
        for (Map<String, Object> row : userMapper.countByPrimaryRole()) {
            String r = String.valueOf(row.get("role")).toLowerCase();
            roleCounts.put(r, ((Number) row.get("count")).longValue());
        }

        var zone = java.time.ZoneOffset.ofHours(8);
        var dayStart = LocalDate.now(zone).atStartOfDay().atOffset(zone);
        UserListResult.HeaderStats stats = new UserListResult.HeaderStats(
                defaultZero(userMapper.countRegisteredSince(dayStart)),
                defaultZero(userMapper.countPending()));
        return new UserListResult(items, pn, ps, total, roleCounts, stats);
    }

    /** POST /api/users — 创建用户（status=active，角色默认 USER）。返回含初始密码明文（随机时） */
    public UserView create(AuthPrincipal me, Map<String, Object> payload) {
        requireCan(me, Capability.USER_CREATE_ALL);
        return createUserInternal(me, payload);
    }

    /** POST /api/users/import — 批量导入。逐行独立执行，返回成功与失败明细（行号/原因）。 */
    public ImportResult importUsers(AuthPrincipal me, Map<String, Object> payload) {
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

        List<UserView> success = new ArrayList<>();
        List<ImportResult.Failure> failures = new ArrayList<>();
        for (int i = 0; i < items.size(); i++) {
            Map<String, Object> item = items.get(i);
            int line = i + 1; // 第 N 条记录（CSV 中对应数据行，表头不计）
            String name = str(item, "realName");
            try {
                success.add(createUserInternal(me, item));
            } catch (ApiException e) {
                failures.add(new ImportResult.Failure(line, name, e.getMessage()));
            } catch (Exception e) {
                failures.add(new ImportResult.Failure(line, name, "数据不合法"));
            }
        }
        return new ImportResult(success, failures);
    }

    /** PATCH /api/users/{id} — 更新资料字段（不改 username / roles / 密码）。管理员可直接改邮箱并清除其待确认申请 */
    public UserView update(AuthPrincipal me, Long id, Map<String, Object> payload) {
        requireCan(me, Capability.USER_UPDATE_ALL);
        UserEntity u = requireUserEntity(id);
        if (payload.containsKey("realName")) {
            u.setRealName(str(payload, "realName"));
            // 默认文字头像随姓名同步（姓名空则回退用户名首字），避免改姓名后各处仍显示旧首字
            u.setAvatarText(deriveAvatarText(u.getRealName(), u.getUsername()));
        }
        if (payload.containsKey("handle")) u.setHandle(str(payload, "handle"));
        if (payload.containsKey("email")) {
            String email = normalizeEmail(str(payload, "email"));
            checkEmailUnique(email, id);
            u.setEmail(email);
            authService.clearPendingEmail(id); // 管理员直接改邮箱，废弃用户待确认的申请
        }
        if (payload.containsKey("studentNo")) u.setStudentNo(blankToNull(str(payload, "studentNo")));
        if (payload.containsKey("className")) u.setClassName(blankToNull(str(payload, "className")));
        if (payload.containsKey("department")) u.setDepartment(blankToNull(str(payload, "department")));
        if (payload.containsKey("avatarUrl")) u.setAvatarUrl(blankToNull(str(payload, "avatarUrl")));
        userMapper.updateById(u);
        return view(u);
    }

    /** PATCH /api/users/me — 本人更新资料（realName/className/department/avatarUrl）。邮箱修改走邮件确认流程，不在此直接改 */
    public UserView updateSelf(AuthPrincipal me, Map<String, Object> payload) {
        if (me == null) throw ApiException.unauthorized();
        UserEntity u = requireUserEntity(me.userId());
        if (payload.containsKey("realName")) {
            u.setRealName(str(payload, "realName"));
            // 默认文字头像随姓名同步（姓名空则回退用户名首字）
            u.setAvatarText(deriveAvatarText(u.getRealName(), u.getUsername()));
        }
        if (payload.containsKey("studentNo")) u.setStudentNo(blankToNull(str(payload, "studentNo")));
        if (payload.containsKey("className")) u.setClassName(blankToNull(str(payload, "className")));
        if (payload.containsKey("department")) u.setDepartment(blankToNull(str(payload, "department")));
        if (payload.containsKey("avatarUrl")) {
            String avatar = blankToNull(str(payload, "avatarUrl"));
            if (avatar != null && !avatar.startsWith("https://")) {
                throw new ApiException(ErrorCode.VALIDATION_FAILED, "头像地址必须是 HTTPS 链接");
            }
            u.setAvatarUrl(avatar);
        }
        userMapper.updateById(u);
        return view(u);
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
        // 禁用：作废该用户全部会话（含 refresh），禁用立即生效，防止其用 refresh 续期存活
        if (disabled) tokenService.revokeAllForUser(id);
        return view(u);
    }

    /** POST /api/users/{id}/activate — 管理员激活账号：inactive（注册未激活）/ pending（待审核）→ active；active 幂等返回 */
    public UserView activate(AuthPrincipal me, Long id) {
        requireCan(me, Capability.USER_DISABLE_ALL);
        UserEntity u = requireUserEntity(id);
        String status = u.getStatus();
        if ("active".equals(status)) return view(u);
        if (!"inactive".equals(status) && !"pending".equals(status)) {
            throw new ApiException(ErrorCode.CONFLICT, "仅可激活「未激活」或「待审核」状态的账号");
        }
        u.setStatus("active");
        u.setUpdatedAt(OffsetDateTime.now());
        userMapper.updateById(u);
        return view(u);
    }

    /** POST /api/users/{id}/roles — 分配角色（body: {roles: [...]} 多角色，兼容旧 {role} 单值） */
    public UserView assignRole(AuthPrincipal me, Long id, List<String> roles) {
        requireCan(me, Capability.ROLE_ASSIGN);
        List<String> normalized = normalizeRoles(roles);
        UserEntity u = requireUserEntity(id);
        if (id.equals(me.userId())) {
            throw new ApiException(ErrorCode.FORBIDDEN, "不能修改自己的角色");
        }
        u.setRoles(normalized);
        userMapper.updateById(u);
        // 角色变更：作废该用户全部会话，强制重新登录（token 内 roles 为签发快照，只有新 token 携带新角色）
        tokenService.revokeAllForUser(id);
        return view(u);
    }

    /** POST /api/users/{id}/reset-password — 重置为随机密码，明文仅返回一次 */
    public Map<String, Object> resetPassword(AuthPrincipal me, Long id) {
        requireCan(me, Capability.USER_UPDATE_ALL);
        UserEntity u = requireUserEntity(id);
        String pwd = randomPassword();
        u.setPasswordHash(passwordEncoder.encode(pwd));
        userMapper.updateById(u);
        // 重置密码：作废该用户全部会话，强制使用新密码重新登录
        tokenService.revokeAllForUser(id);
        return Map.of("id", String.valueOf(id), "username", u.getUsername(), "password", pwd);
    }

    // ── internal ──

    private UserView createUserInternal(AuthPrincipal me, Map<String, Object> payload) {
        String username = blankToNull(str(payload, "username"));
        if (username == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "用户名不能为空");
        }
        String finalUsername = username;
        // 用户名忽略大小写查重（PG 默认大小写敏感；登录已按 LOWER 匹配，避免出现仅大小写不同的歧义账号）
        Long exists = userMapper.selectCount(new LambdaQueryWrapper<UserEntity>()
                .apply("LOWER(username) = {0}", finalUsername.toLowerCase()));
        if (exists != null && exists > 0) {
            // 不再静默改名：用户名重复直接报错，由导入失败明细提示
            throw new ApiException(ErrorCode.CONFLICT, "用户名已存在: " + finalUsername);
        }

        List<String> roles = normalizeRoles(roleList(payload));
        String realName = str(payload, "realName");
        // 初始密码必填（管理员直接设置，不允许随机/留空，避免用户无法登录）
        String rawPwd = str(payload, "password");
        if (rawPwd == null || rawPwd.isBlank()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "初始密码不能为空");
        }
        // 学号/邮箱重复校验（email 有 DB 唯一约束，这里提前给出友好错误，避免 500）
        String studentNo = blankToNull(str(payload, "studentNo"));
        String email = normalizeEmail(str(payload, "email")); // 归一化：trim+小写+格式校验，与登录匹配口径一致
        if (studentNo != null) {
            Long dup = userMapper.selectCount(new LambdaQueryWrapper<UserEntity>()
                    .eq(UserEntity::getStudentNo, studentNo));
            if (dup != null && dup > 0) {
                throw new ApiException(ErrorCode.CONFLICT, "学号已存在: " + studentNo);
            }
        }
        if (email != null) {
            Long dup = userMapper.selectCount(new LambdaQueryWrapper<UserEntity>()
                    .apply("LOWER(email) = {0}", email));
            if (dup != null && dup > 0) {
                throw new ApiException(ErrorCode.CONFLICT, "邮箱已被使用: " + email);
            }
        }

        UserEntity u = new UserEntity();
        u.setUsername(finalUsername);
        u.setRealName(realName == null || realName.isBlank() ? finalUsername : realName.trim());
        u.setHandle(str(payload, "handle"));
        u.setEmail(email);
        u.setStudentNo(studentNo);
        u.setClassName(blankToNull(str(payload, "className")));
        u.setDepartment(blankToNull(str(payload, "department")));
        u.setRoles(roles);
        u.setPasswordHash(passwordEncoder.encode(rawPwd.trim()));
        u.setStatus("active");
        u.setRating(1500);
        u.setSolved(0);
        u.setSubmissions(0);
        u.setRegisteredAt(OffsetDateTime.now());
        userMapper.insert(u);
        return view(u);
    }

    private static String normalizeRole(String role) {
        String upper = role == null ? "" : role.trim().toUpperCase();
        if (!ALLOWED_ROLES.contains(upper)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "非法角色: " + role);
        }
        return upper;
    }

    /**
     * 多角色规范化：白名单校验 → 去重(保序) → super 折叠为 [SUPER] → 移除与任一管理角色并存的 USER →
     * 空回退 [USER]。顺序保留调用方传入顺序（主角色 = 第一个，仅用于展示/登录落地页；权限始终取并集）。
     */
    private static List<String> normalizeRoles(List<String> roles) {
        List<String> out = new ArrayList<>();
        if (roles != null) {
            for (String r : roles) {
                String upper = normalizeRole(r);
                if (!out.contains(upper)) out.add(upper);
            }
        }
        if (out.contains("SUPER")) return List.of("SUPER");
        if (out.contains("TEACHER") || out.contains("ADMIN")) out.remove("USER");
        if (out.isEmpty()) out.add("USER");
        return List.copyOf(out);
    }

    /** 从 payload 提取角色列表：优先 roles 数组，兼容旧 role 单值，都无则空（默认学生） */
    @SuppressWarnings("unchecked")
    private static List<String> roleList(Map<String, Object> payload) {
        Object raw = payload == null ? null : payload.get("roles");
        if (raw instanceof List<?> list) {
            List<String> out = new ArrayList<>();
            for (Object o : list) if (o != null) out.add(String.valueOf(o));
            return out;
        }
        Object single = payload == null ? null : payload.get("role");
        if (single != null && !String.valueOf(single).isBlank()) return List.of(String.valueOf(single));
        return List.of();
    }

    private static long defaultZero(Long v) {
        return v == null ? 0L : v;
    }

    /** users.solved/submissions 是历史字段，已不随判题回写。 */
    public UserView view(UserEntity user) {
        return UserView.from(user, userStatsMapper.countPublicSolvedProblems(user.getId()),
                userStatsMapper.countFormalSubmissions(user.getId()));
    }

    /** 用户公开资料（全局搜索/查看他人个人中心）：仅公开字段，不含邮箱/密码等隐私 */
    public Map<String, Object> publicProfile(Long id) {
        UserEntity u = userMapper.selectById(id);
        if (u == null || !"active".equals(u.getStatus())) throw new ApiException(ErrorCode.NOT_FOUND, "用户不存在");
        Map<String, Object> m = new java.util.LinkedHashMap<>();
        m.put("id", u.getId());
        m.put("username", u.getUsername());
        m.put("realName", u.getRealName());
        m.put("avatarText", u.getAvatarText());
        m.put("avatarUrl", u.getAvatarUrl());
        m.put("className", u.getClassName() != null ? u.getClassName() : u.getDepartment());
        m.put("role", (u.getRoles() == null || u.getRoles().isEmpty() ? "user" : u.getRoles().get(0)).toLowerCase());
        m.put("rating", u.getRating());
        m.put("solved", userStatsMapper.countPublicSolvedProblems(id));
        m.put("submissions", userStatsMapper.countPublicSubmissions(id));
        m.put("rank", userStatsMapper.selectRankByRating(id, u.getRating()));
        return m;
    }

    private static String str(Map<String, Object> payload, String key) {
        Object v = payload.get(key);
        return v == null ? null : String.valueOf(v);
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    /** 默认文字头像：姓名首字（大写），姓名空则回退用户名首字，再空为 "?"（与注册口径一致） */
    private static String deriveAvatarText(String realName, String username) {
        String base = realName == null || realName.isBlank() ? username : realName;
        return base == null || base.isBlank() ? "?" : base.substring(0, 1).toUpperCase();
    }

    /** 邮箱唯一校验（排除自身 id，避免更新时误伤）；email 为空/未修改时跳过。忽略大小写，与登录匹配口径一致 */
    private void checkEmailUnique(String email, Long excludeId) {
        if (email == null) return;
        Long dup = userMapper.selectCount(new LambdaQueryWrapper<UserEntity>()
                .apply("LOWER(email) = {0}", email.toLowerCase())
                .ne(excludeId != null, UserEntity::getId, excludeId));
        if (dup != null && dup > 0) {
            throw new ApiException(ErrorCode.CONFLICT, "邮箱已被使用: " + email);
        }
    }

    /** 邮箱归一化：trim + 小写 + 格式校验（与注册/改邮箱确认口径一致，避免同邮箱大小写差异绕过唯一性） */
    private static String normalizeEmail(String email) {
        String mail = blankToNull(email);
        if (mail == null) return null;
        mail = mail.toLowerCase();
        if (!mail.matches("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "邮箱格式不正确");
        }
        return mail;
    }

    private static String randomPassword() {
        return UUID.randomUUID().toString().replace("-", "").substring(0, 12);
    }
}
