package com.eduoj.user.dto;

import com.eduoj.common.security.Role;
import com.eduoj.user.entity.UserEntity;

import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * 用户视图(对齐前端 domain.ts User;不含密码/2FA 密钥等敏感字段)。
 * capabilities = 角色模板并集 + 个人附加授权(05 §2.3),供前端做展示裁剪。
 */
public record UserView(
        String id,
        String username,
        String handle,
        String realName,
        String avatarText,
        String avatarUrl,          // 头像图片 URL（COS avatar 目录；无则前端回退文字头像）
        String email,
        String studentNo,
        String className,
        String department,
        String role,                 // 主角色(roles[0],前端当前视图默认值)
        List<String> roles,
        String status,
        int rating,
        int solved,
        int submissions,
        String registeredAt,
        String lastLoginAt,
        Set<String> capabilities) {

    public static UserView from(UserEntity u, int solved, int submissions) {
        Set<String> caps = new LinkedHashSet<>();
        for (String r : u.getRoles()) {
            caps.addAll(Role.defaultCapabilities(Role.valueOf(r)));
        }
        if (u.getExtraGrants() != null) caps.addAll(u.getExtraGrants());
        List<String> roles = u.getRoles().stream().map(String::toLowerCase).toList();
        return new UserView(
                String.valueOf(u.getId()), u.getUsername(), u.getHandle(), u.getRealName(),
                u.getAvatarText(), u.getAvatarUrl(), u.getEmail(), u.getStudentNo(), u.getClassName(), u.getDepartment(),
                roles.isEmpty() ? "user" : roles.get(0), roles, u.getStatus(),
                u.getRating(), solved, submissions,
                u.getRegisteredAt() == null ? null : u.getRegisteredAt().toString(),
                u.getLastLoginAt() == null ? null : u.getLastLoginAt().toString(),
                caps);
    }
}
