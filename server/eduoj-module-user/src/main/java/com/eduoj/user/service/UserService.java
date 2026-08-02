package com.eduoj.user.service;

import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.common.security.Capability;
import com.eduoj.user.dto.UserView;
import com.eduoj.user.entity.UserEntity;
import com.eduoj.user.mapper.UserMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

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

    /** GET /api/users — 用户列表（可选 keyword 模糊搜索 username/realName/email/studentNo） */
    public List<UserView> list(AuthPrincipal me, String keyword) {
        requireCan(me, Capability.USER_LIST_ALL);
        List<UserEntity> users;
        if (keyword != null && !keyword.isBlank()) {
            String kw = keyword.trim();
            users = userMapper.selectList(new com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper<UserEntity>()
                    .like(UserEntity::getUsername, kw)
                    .or().like(UserEntity::getRealName, kw)
                    .or().like(UserEntity::getEmail, kw)
                    .or().like(UserEntity::getStudentNo, kw)
                    .orderByDesc(UserEntity::getId));
        } else {
            users = userMapper.selectList(new com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper<UserEntity>()
                    .orderByDesc(UserEntity::getId));
        }
        return users.stream().map(UserView::from).toList();
    }

    /** POST /api/users — 创建用户（初始密码随机，status=active，角色默认 USER） */
    public UserView create(AuthPrincipal me, Map<String, Object> payload) {
        requireCan(me, Capability.USER_CREATE_ALL);
        String username = str(payload, "username");
        String realName = str(payload, "realName");
        if (username == null || username.isBlank()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "用户名不能为空");
        }
        Long exists = userMapper.selectCount(new com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper<UserEntity>()
                .eq(UserEntity::getUsername, username.trim()));
        if (exists != null && exists > 0) {
            throw new ApiException(ErrorCode.CONFLICT, "用户名已存在");
        }

        UserEntity u = new UserEntity();
        u.setUsername(username.trim());
        u.setRealName(realName == null || realName.isBlank() ? username.trim() : realName.trim());
        u.setHandle(str(payload, "handle"));
        u.setEmail(blankToNull(str(payload, "email")));
        u.setStudentNo(blankToNull(str(payload, "studentNo")));
        u.setClassName(blankToNull(str(payload, "className")));
        u.setDepartment(blankToNull(str(payload, "department")));
        // 初始随机密码（12 位），管理员线下告知或走重置
        u.setPasswordHash(passwordEncoder.encode(randomPassword()));
        u.setRoles(List.of("USER"));
        u.setStatus("active");
        u.setRating(0);
        u.setSolved(0);
        u.setSubmissions(0);
        u.setRegisteredAt(java.time.OffsetDateTime.now());
        userMapper.insert(u);
        return UserView.from(u);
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

    /** POST /api/users/import — 批量导入（body: {names: string[]}，按姓名创建账号） */
    public List<UserView> importUsers(AuthPrincipal me, Map<String, Object> payload) {
        requireCan(me, Capability.USER_CREATE_ALL);
        Object raw = payload.get("names");
        if (!(raw instanceof List<?> names) || names.isEmpty()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "names 不能为空");
        }
        return names.stream()
                .map(String::valueOf)
                .map(name -> create(me, Map.of("realName", name, "username", genUsername(name))))
                .toList();
    }

    /** POST /api/users/{id}/roles — 分配主角色（body: {role: user|teacher|admin|super}） */
    public UserView assignRole(AuthPrincipal me, Long id, String role) {
        requireCan(me, Capability.ROLE_ASSIGN);
        String upper = role == null ? "" : role.trim().toUpperCase();
        Set<String> allowed = Set.of("USER", "TEACHER", "ADMIN", "SUPER");
        if (!allowed.contains(upper)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "非法角色: " + role);
        }
        UserEntity u = requireUserEntity(id);
        if (id.equals(me.userId())) {
            throw new ApiException(ErrorCode.FORBIDDEN, "不能修改自己的角色");
        }
        u.setRoles(List.of(upper));
        userMapper.updateById(u);
        return UserView.from(u);
    }

    // ── helpers ──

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
