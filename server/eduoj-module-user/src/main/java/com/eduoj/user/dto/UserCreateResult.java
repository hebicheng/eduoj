package com.eduoj.user.dto;

/**
 * 创建/导入用户的结果：附带初始密码明文。
 * password 仅在系统随机生成时返回（管理员转告用户，仅此一次）；管理员显式指定时返回 null。
 */
public record UserCreateResult(UserView user, String password) {
}
