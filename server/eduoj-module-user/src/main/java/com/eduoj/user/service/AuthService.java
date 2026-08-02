package com.eduoj.user.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.user.entity.UserEntity;
import com.eduoj.user.mapper.UserMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

import java.time.OffsetDateTime;

/**
 * 登录(05 FR-U0102/U0104)。
 * 登录失败锁定、频控在 P0 暂未接入(依赖 06 安全策略配置),接入时在此扩展。
 */
@Service
@RequiredArgsConstructor
public class AuthService {

    private final UserMapper userMapper;
    private final PasswordEncoder passwordEncoder;
    private final TokenService tokenService;

    public record LoginResult(String token, UserEntity user) {}

    public LoginResult login(String account, String password, boolean remember) {
        UserEntity user = userMapper.selectOne(new LambdaQueryWrapper<UserEntity>()
                .eq(UserEntity::getUsername, account)
                .or().eq(UserEntity::getEmail, account));
        if (user == null || !passwordEncoder.matches(password, user.getPasswordHash())) {
            throw new ApiException(ErrorCode.UNAUTHORIZED, "账号或密码错误");
        }
        switch (user.getStatus()) {
            case "active" -> { /* ok */ }
            case "pending" -> throw new ApiException(ErrorCode.LOCKED, "账号待审核，请等待管理员通过");
            case "inactive" -> throw new ApiException(ErrorCode.LOCKED, "账号未激活，请先完成邮箱激活");
            case "locked" -> throw new ApiException(ErrorCode.LOCKED, "账号已临时锁定，请稍后再试");
            case "disabled" -> throw new ApiException(ErrorCode.LOCKED, "账号已被封禁，如有疑问请联系管理员");
            default -> throw new ApiException(ErrorCode.LOCKED, "账号状态异常");
        }

        user.setLastLoginAt(OffsetDateTime.now());
        userMapper.updateById(user);
        String token = tokenService.issue(user.getId(), user.getRoles(), remember);
        return new LoginResult(token, user);
    }

    public UserEntity requireUser(Long userId) {
        UserEntity user = userMapper.selectById(userId);
        if (user == null || "disabled".equals(user.getStatus())) throw ApiException.unauthorized();
        return user;
    }
}
