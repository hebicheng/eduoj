package com.eduoj.user.dto;

import com.eduoj.user.entity.UserEntity;

import java.util.List;

/**
 * 用户管理列表行视图（精简字段，仅列表页消费，去掉 handle/avatar/rating/solved/capabilities 等
 * 详情/鉴权才需要的字段，避免逐行序列化浪费）。
 */
public record UserListRow(
        String id,
        String username,
        String realName,
        String studentNo,
        String email,
        String className,
        String department,
        String status,
        String role,                 // 主角色（小写，前端 ROLE_LABEL 展示）
        List<String> roles,
        String avatarUrl,            // 真实头像（有则列表/编辑弹窗展示图片头像）
        String registeredAt,
        String lastLoginAt) {        // 上次登录时间（用户管理列表展示）

    public static UserListRow from(UserEntity u) {
        List<String> roles = u.getRoles() == null ? List.of()
                : u.getRoles().stream().map(String::toLowerCase).toList();
        return new UserListRow(
                String.valueOf(u.getId()), u.getUsername(), u.getRealName(), u.getStudentNo(), u.getEmail(),
                u.getClassName(), u.getDepartment(), u.getStatus(),
                roles.isEmpty() ? "user" : roles.get(0), roles,
                u.getAvatarUrl(),
                u.getRegisteredAt() == null ? null : u.getRegisteredAt().toString(),
                u.getLastLoginAt() == null ? null : u.getLastLoginAt().toString());
    }
}
