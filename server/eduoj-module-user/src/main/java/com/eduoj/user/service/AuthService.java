package com.eduoj.user.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.common.security.PasswordPolicy;
import com.eduoj.infra.mail.MailService;
import com.eduoj.infra.mail.MailTemplate;
import com.eduoj.infra.system.SystemConfigService;
import com.eduoj.user.entity.UserEntity;
import com.eduoj.user.mapper.UserMapper;
import com.xingyuv.captcha.model.common.ResponseModel;
import com.xingyuv.captcha.model.vo.CaptchaVO;
import com.xingyuv.captcha.service.CaptchaService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

/**
 * 登录 / 忘记密码 / 重置密码（05 FR-U0102/U0104 + 06 §2/§3 安全策略）。
 * <p>
 * 06 安全策略（本期落地）：
 * - 登录失败锁定：Redis 计数，连续失败 N 次锁定 M 分钟（可配置，默认 5 次 / 15 分钟）
 * - 密码强度：重置密码按 passwordMinStrength 校验
 * - 会话限制（maxSessions）在 TokenService 注册表实现
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class AuthService {

    private static final String FAIL_KEY_PREFIX = "auth:fail:";
    private static final String LOCK_KEY_PREFIX = "auth:lock:";
    private static final String RESET_KEY_PREFIX = "pwd:reset:";
    private static final String ACTIVATE_KEY_PREFIX = "pwd:activate:";
    private static final String EMAIL_CHANGE_KEY_PREFIX = "email:change:";  // userId → 待确认新邮箱
    private static final String EMAIL_TOKEN_KEY_PREFIX = "email:token:";    // 确认 token → userId
    private static final Duration RESET_TOKEN_TTL = Duration.ofMinutes(30);
    private static final Duration ACTIVATE_TOKEN_TTL = Duration.ofHours(24);
    private static final Duration EMAIL_CHANGE_TTL = Duration.ofMinutes(30);

    private final UserMapper userMapper;
    private final PasswordEncoder passwordEncoder;
    private final TokenService tokenService;
    private final StringRedisTemplate redis;
    private final SystemConfigService configService;
    private final MailService mailService;
    private final CaptchaService captchaService;

    public record LoginResult(String token, String refreshToken, UserEntity user) {}

    /** 注册结果：activation = none（无需激活）/ email（激活邮件已发送）/ manual（需管理员手动激活） */
    public record RegisterResult(UserEntity user, String activation) {}

    /** 滑动验证码二次校验：captchaVerification 由前端滑块 success 回调提供；失败直接拒绝（挡批量爆破/刷号） */
    private void verifyCaptcha(String captchaVerification) {
        if (captchaVerification == null || captchaVerification.isBlank()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "请先完成滑动验证");
        }
        CaptchaVO vo = new CaptchaVO();
        vo.setCaptchaVerification(captchaVerification);
        ResponseModel resp = captchaService.verification(vo);
        if (!resp.isSuccess()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "滑动验证失败或已过期，请重试");
        }
    }

    public LoginResult login(String account, String password, boolean remember, String ip, String device, String captchaVerification) {
        verifyCaptcha(captchaVerification);
        String accountKey = account == null ? "" : account.trim().toLowerCase();
        checkLocked(accountKey);

        // 用户名/邮箱忽略大小写匹配（数据库为 PG，默认比较大小写敏感）
        UserEntity user = userMapper.selectOne(new LambdaQueryWrapper<UserEntity>()
                .and(w -> w
                        .apply("LOWER(username) = {0}", accountKey)
                        .or()
                        .apply("LOWER(email) = {0}", accountKey)));
        if (user == null || !passwordEncoder.matches(password, user.getPasswordHash())) {
            recordFailure(accountKey);
            throw new ApiException(ErrorCode.UNAUTHORIZED, "账号或密码错误");
        }
        clearFailure(accountKey);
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
        TokenService.Tokens tokens = tokenService.issueWithRefresh(user.getId(), user.getRoles(), remember, device, ip);
        return new LoginResult(tokens.accessToken(), tokens.refreshToken(), user);
    }

    public UserEntity requireUser(Long userId) {
        UserEntity user = userMapper.selectById(userId);
        if (user == null || "disabled".equals(user.getStatus())) throw ApiException.unauthorized();
        return user;
    }

    /**
     * 校验目标用户存在且激活（用于查看他人公开数据，如他人主页统计/热力图）。
     * 与 requireUser 不同：用户不存在返回 404 而非 401——
     * 401 会被前端 http 层当作会话失效清 token 跳登录，而"目标用户不存在"应走统一 404 页。
     */
    public UserEntity requirePublicUser(Long userId) {
        UserEntity user = userMapper.selectById(userId);
        if (user == null || !"active".equals(user.getStatus())) {
            throw new ApiException(ErrorCode.NOT_FOUND, "用户不存在");
        }
        return user;
    }

    // ── 忘记密码 / 重置密码（06 §2 siteUrl + 邮件通知） ──

    /**
     * 发送重置密码邮件。返回是否真正发出；账号不存在/邮件不可用/siteUrl 缺失/发送失败均返回 false（防账号枚举）。
     */
    public boolean forgotPassword(String account) {
        UserEntity user = findByIdentity(account);
        if (user == null || user.getEmail() == null || user.getEmail().isBlank()) return false; // 防枚举

        String siteUrl = configService.getString(SystemConfigService.GROUP_SITE, "siteUrl").trim();
        if (!mailAvailable() || siteUrl.isEmpty()) {
            log.warn("邮件服务/siteUrl 未配置，用户 {} 的忘记密码请求静默跳过", user.getEmail());
            return false; // 防枚举：与「用户不存在」行为一致
        }

        String token = UUID.randomUUID().toString().replace("-", "");
        redis.opsForValue().set(RESET_KEY_PREFIX + token, String.valueOf(user.getId()), RESET_TOKEN_TTL);
        String resetLink = siteUrl.replaceAll("/+$", "") + "/reset-password?token=" + token;
        String siteName = configService.getString(SystemConfigService.GROUP_SITE, "siteName");
        String html = MailTemplate.resetPassword(siteName, siteUrl, resetLink, (int) RESET_TOKEN_TTL.toMinutes());

        MailService.SendResult result = mailService.trySend(mailSettings(), user.getEmail(),
                "【" + siteName + "】重置密码", html);
        if (!result.ok()) {
            log.warn("forgot password mail failed to={}: {}", user.getEmail(), result.message());
            return false;
        }
        return true;
    }

    /** 用一次性 token 重置密码：校验强度 + 更新密码 + 吊销该用户全部会话 */
    public void resetPassword(String token, String newPassword) {
        String key = RESET_KEY_PREFIX + token;
        String userIdStr = redis.opsForValue().get(key);
        if (userIdStr == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "重置链接无效或已过期，请重新申请");
        }
        Long userId;
        try {
            userId = Long.valueOf(userIdStr);
        } catch (NumberFormatException e) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "重置链接无效或已过期，请重新申请");
        }
        String strength = configService.getString(SystemConfigService.GROUP_SECURITY, "passwordMinStrength");
        if (!PasswordPolicy.matches(strength, newPassword)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "密码强度不足：" + PasswordPolicy.describe(strength));
        }
        UserEntity user = userMapper.selectById(userId);
        if (user == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "重置链接无效或已过期，请重新申请");
        }
        user.setPasswordHash(passwordEncoder.encode(newPassword));
        user.setUpdatedAt(OffsetDateTime.now());
        userMapper.updateById(user);
        redis.delete(key);
        tokenService.revokeAllForUser(userId); // 改密后旧会话全部失效
    }

    // ── 登录失败锁定 ──

    private boolean lockEnabled() {
        return configService.getBool(SystemConfigService.GROUP_SECURITY, "loginFailLockEnabled");
    }

    private void checkLocked(String accountKey) {
        if (!lockEnabled()) return;
        String ttl = redis.opsForValue().get(LOCK_KEY_PREFIX + accountKey);
        if (ttl != null) {
            long remain = redis.getExpire(LOCK_KEY_PREFIX + accountKey);
            throw new ApiException(ErrorCode.LOCKED,
                    "账号已锁定，请 " + Math.max(1, remain) + " 秒后再试");
        }
    }

    private void recordFailure(String accountKey) {
        if (!lockEnabled()) return;
        int threshold = configService.getInt(SystemConfigService.GROUP_SECURITY, "loginFailThreshold");
        int lockMinutes = configService.getInt(SystemConfigService.GROUP_SECURITY, "loginFailLockMinutes");
        String failKey = FAIL_KEY_PREFIX + accountKey;
        Long count = redis.opsForValue().increment(failKey);
        if (count != null && count == 1) {
            redis.expire(failKey, Duration.ofMinutes(lockMinutes));
        }
        if (count != null && count >= threshold) {
            redis.opsForValue().set(LOCK_KEY_PREFIX + accountKey, "1", Duration.ofMinutes(lockMinutes));
            redis.delete(failKey);
        }
    }

    private void clearFailure(String accountKey) {
        redis.delete(FAIL_KEY_PREFIX + accountKey);
    }

    // ── 注册 / 邮箱激活 / 修改密码（06 §2 账号与注册，本期落地） ──

    /**
     * 开放注册（需配置 openRegister=true）：
     * 用户名 + 邮箱 + 密码 → 邮箱域名白名单校验 → 密码强度校验 → 建号；
     * requireEmailActivation 开启时进入 inactive 状态并发激活邮件。
     */
    public RegisterResult register(String username, String email, String password, String captchaVerification) {
        verifyCaptcha(captchaVerification);
        if (!configService.getBool(SystemConfigService.GROUP_ACCOUNT, "openRegister")) {
            throw new ApiException(ErrorCode.CONFLICT, "暂未开放注册，请联系管理员创建账号");
        }
        String uname = username == null ? "" : username.trim();
        String mail = email == null ? "" : email.trim().toLowerCase();
        if (!uname.matches("[A-Za-z0-9_.-]{3,32}")) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "用户名需 3-32 位，仅限字母、数字、下划线、点或短横线");
        }
        if (!mail.matches("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "邮箱格式不正确");
        }
        checkDomainWhitelist(mail);

        long exists = userMapper.selectCount(new LambdaQueryWrapper<UserEntity>()
                .and(w -> w
                        .apply("LOWER(username) = {0}", uname.toLowerCase())
                        .or()
                        .apply("LOWER(email) = {0}", mail)));
        if (exists > 0) {
            throw new ApiException(ErrorCode.CONFLICT, "用户名或邮箱已被注册");
        }
        String strength = configService.getString(SystemConfigService.GROUP_SECURITY, "passwordMinStrength");
        if (!PasswordPolicy.matches(strength, password)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "密码强度不足：" + PasswordPolicy.describe(strength));
        }

        boolean needActivation = configService.getBool(SystemConfigService.GROUP_ACCOUNT, "requireEmailActivation");
        UserEntity user = new UserEntity();
        user.setUsername(uname);
        user.setEmail(mail);
        user.setRealName(uname);
        user.setAvatarText(uname.isEmpty() ? "?" : uname.substring(0, 1).toUpperCase());
        user.setRoles(java.util.List.of(
                configService.getString(SystemConfigService.GROUP_ACCOUNT, "defaultRole")));
        user.setStatus(needActivation ? "inactive" : "active");
        user.setPasswordHash(passwordEncoder.encode(password));
        user.setRating(1500);
        user.setSolved(0);
        user.setSubmissions(0);
        user.setRegisteredAt(OffsetDateTime.now());
        userMapper.insert(user);

        boolean emailSent = false;
        if (needActivation) {
            emailSent = sendActivation(user);
        }
        String activation = !needActivation ? "none" : (emailSent ? "email" : "manual");
        return new RegisterResult(user, activation);
    }

    /** 用邮件中的一次性 token 激活账号（幂等：已激活直接成功） */
    public void activate(String token) {
        String key = ACTIVATE_KEY_PREFIX + token;
        String uid = redis.opsForValue().get(key);
        if (uid == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "激活链接无效或已过期");
        }
        try {
            UserEntity user = userMapper.selectById(Long.valueOf(uid));
            if (user == null) {
                throw new ApiException(ErrorCode.VALIDATION_FAILED, "激活链接无效或已过期");
            }
            if (!"inactive".equals(user.getStatus())) {
                redis.delete(key); // 已激活：幂等成功
                return;
            }
            user.setStatus("active");
            user.setUpdatedAt(OffsetDateTime.now());
            userMapper.updateById(user);
            redis.delete(key);
        } catch (NumberFormatException e) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "激活链接无效或已过期");
        }
    }

    /** 修改密码：校验原密码 + 新密码强度；成功后保留当前会话、踢出其他设备 */
    public void changePassword(Long userId, String oldPassword, String newPassword, String keepJti) {
        UserEntity user = userMapper.selectById(userId);
        if (user == null) throw ApiException.unauthorized();
        if (!passwordEncoder.matches(oldPassword, user.getPasswordHash())) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "原密码不正确");
        }
        String strength = configService.getString(SystemConfigService.GROUP_SECURITY, "passwordMinStrength");
        if (!PasswordPolicy.matches(strength, newPassword)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "新密码强度不足：" + PasswordPolicy.describe(strength));
        }
        user.setPasswordHash(passwordEncoder.encode(newPassword));
        user.setUpdatedAt(OffsetDateTime.now());
        userMapper.updateById(user);
        tokenService.revokeOthers(userId, keepJti);
    }

    /** 邮箱域名白名单：精确域名 或 *. 前缀子域通配；白名单为空 = 不限制 */
    private void checkDomainWhitelist(String email) {
        List<String> whitelist = configService.getStringList(SystemConfigService.GROUP_ACCOUNT, "registerDomainWhitelist");
        if (whitelist == null || whitelist.isEmpty()) return;
        String domain = email.substring(email.indexOf('@') + 1).toLowerCase();
        for (String rule : whitelist) {
            String r = rule.trim().toLowerCase();
            if (r.isEmpty()) continue;
            if (r.startsWith("*.") && domain.endsWith(r.substring(1))) return; // 子域通配
            if (domain.equals(r)) return; // 精确匹配
        }
        throw new ApiException(ErrorCode.FORBIDDEN, "该邮箱域名不在注册白名单内，请使用学校邮箱注册");
    }

    /** 发送激活邮件；邮件不可用 / siteUrl 缺失 / 发送失败时返回 false（注册仍成功，需管理员手动激活） */
    private boolean sendActivation(UserEntity user) {
        if (!mailAvailable()) {
            log.warn("邮件服务未配置，用户 {} (id={}) 需管理员手动激活", user.getEmail(), user.getId());
            return false;
        }
        String siteUrl = configService.getString(SystemConfigService.GROUP_SITE, "siteUrl").trim();
        if (siteUrl.isEmpty()) {
            log.warn("siteUrl 未配置，无法生成激活链接，用户 {} (id={}) 需管理员手动激活", user.getEmail(), user.getId());
            return false;
        }
        String token = UUID.randomUUID().toString().replace("-", "");
        redis.opsForValue().set(ACTIVATE_KEY_PREFIX + token, String.valueOf(user.getId()), ACTIVATE_TOKEN_TTL);
        String activateLink = siteUrl.replaceAll("/+$", "") + "/activate?token=" + token;
        String siteName = configService.getString(SystemConfigService.GROUP_SITE, "siteName");
        String html = MailTemplate.activate(siteName, siteUrl, activateLink, (int) ACTIVATE_TOKEN_TTL.toHours());
        MailService.SendResult result = mailService.trySend(mailSettings(), user.getEmail(),
                "【" + siteName + "】激活你的账号", html);
        if (!result.ok()) {
            log.warn("activation mail failed to={}: {}", user.getEmail(), result.message());
            return false;
        }
        return true;
    }

    // ── 修改邮箱（需邮件确认，纯 Redis pending，与 token 同生命周期 30min） ──

    /** 发起改邮箱：归一化校验 → 唯一性查重 → 存 pending+token → 发确认邮件到新邮箱。返回是否发出（邮件不可用 false） */
    public boolean requestEmailChange(Long userId, String newEmail) {
        if (userId == null) throw ApiException.unauthorized();
        String mail = normalizeEmail(newEmail);
        Long dup = userMapper.selectCount(new LambdaQueryWrapper<UserEntity>()
                .eq(UserEntity::getEmail, mail)
                .ne(UserEntity::getId, userId));
        if (dup != null && dup > 0) {
            throw new ApiException(ErrorCode.CONFLICT, "邮箱已被使用: " + mail);
        }
        String token = UUID.randomUUID().toString().replace("-", "");
        redis.opsForValue().set(EMAIL_CHANGE_KEY_PREFIX + userId, mail, EMAIL_CHANGE_TTL);
        redis.opsForValue().set(EMAIL_TOKEN_KEY_PREFIX + token, String.valueOf(userId), EMAIL_CHANGE_TTL);
        return sendEmailChange(userId, mail, token);
    }

    /** 确认改邮箱：token → userId → newEmail → 二次查重 → 落库 → 清 key（匿名白名单，点邮件链接访问） */
    public void confirmEmailChange(String token) {
        String key = EMAIL_TOKEN_KEY_PREFIX + token;
        String uid = redis.opsForValue().get(key);
        if (uid == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "验证链接无效或已过期，请重新发起");
        }
        Long userId;
        try {
            userId = Long.valueOf(uid);
        } catch (NumberFormatException e) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "验证链接无效或已过期，请重新发起");
        }
        String newEmail = redis.opsForValue().get(EMAIL_CHANGE_KEY_PREFIX + userId);
        if (newEmail == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "验证链接无效或已过期，请重新发起");
        }
        // 二次查重：pending 期间目标地址可能已被他人注册（防抢注）
        Long dup = userMapper.selectCount(new LambdaQueryWrapper<UserEntity>()
                .eq(UserEntity::getEmail, newEmail)
                .ne(UserEntity::getId, userId));
        if (dup != null && dup > 0) {
            redis.delete(key);
            redis.delete(EMAIL_CHANGE_KEY_PREFIX + userId);
            throw new ApiException(ErrorCode.CONFLICT, "该邮箱已被使用，请更换邮箱后重新发起");
        }
        UserEntity user = userMapper.selectById(userId);
        if (user == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "验证链接无效或已过期，请重新发起");
        }
        user.setEmail(newEmail);
        user.setUpdatedAt(OffsetDateTime.now());
        userMapper.updateById(user);
        redis.delete(key);
        redis.delete(EMAIL_CHANGE_KEY_PREFIX + userId);
    }

    /** 当前待确认新邮箱（GET /api/users/me/email-change，profile 页展示"待验证"）；无申请返回 null */
    public String pendingEmailOf(Long userId) {
        if (userId == null) return null;
        return redis.opsForValue().get(EMAIL_CHANGE_KEY_PREFIX + userId);
    }

    /** 清除 pending（管理员直接改邮箱时调用，避免残留待确认申请） */
    public void clearPendingEmail(Long userId) {
        if (userId != null) {
            redis.delete(EMAIL_CHANGE_KEY_PREFIX + userId);
        }
    }

    private boolean sendEmailChange(Long userId, String newEmail, String token) {
        if (!mailAvailable()) {
            log.warn("邮件服务未配置，用户 {} 改邮箱确认邮件未发送", userId);
            return false;
        }
        String siteUrl = configService.getString(SystemConfigService.GROUP_SITE, "siteUrl").trim();
        if (siteUrl.isEmpty()) {
            log.warn("siteUrl 未配置，用户 {} 改邮箱确认邮件未发送", userId);
            return false;
        }
        String confirmLink = siteUrl.replaceAll("/+$", "") + "/verify-email?token=" + token;
        String siteName = configService.getString(SystemConfigService.GROUP_SITE, "siteName");
        String html = MailTemplate.emailChange(siteName, siteUrl, confirmLink, (int) EMAIL_CHANGE_TTL.toMinutes());
        MailService.SendResult result = mailService.trySend(mailSettings(), newEmail,
                "【" + siteName + "】验证你的新邮箱", html);
        if (!result.ok()) {
            log.warn("email change mail failed to={}: {}", newEmail, result.message());
            return false;
        }
        return true;
    }

    private String normalizeEmail(String email) {
        if (email == null || email.isBlank()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "邮箱不能为空");
        }
        String mail = email.trim().toLowerCase();
        if (!mail.matches("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "邮箱格式不正确");
        }
        return mail;
    }

    // ── 工具 ──

    private UserEntity findByIdentity(String account) {
        if (account == null || account.isBlank()) return null;
        // 与 login 一致：用户名/邮箱忽略大小写匹配
        String key = account.trim().toLowerCase();
        return userMapper.selectOne(new LambdaQueryWrapper<UserEntity>()
                .and(w -> w
                        .apply("LOWER(username) = {0}", key)
                        .or()
                        .apply("LOWER(email) = {0}", key)));
    }

    private boolean mailAvailable() {
        return configService.getBool(SystemConfigService.GROUP_MAIL, "enabled")
                && !configService.getString(SystemConfigService.GROUP_MAIL, "host").isBlank();
    }

    private MailService.MailSettings mailSettings() {
        return new MailService.MailSettings(
                configService.getString(SystemConfigService.GROUP_MAIL, "host"),
                configService.getInt(SystemConfigService.GROUP_MAIL, "port"),
                configService.getString(SystemConfigService.GROUP_MAIL, "encryption"),
                configService.getString(SystemConfigService.GROUP_MAIL, "username"),
                configService.getString(SystemConfigService.GROUP_MAIL, "password"),
                configService.getString(SystemConfigService.GROUP_MAIL, "fromName"),
                configService.getInt(SystemConfigService.GROUP_MAIL, "timeoutSeconds"));
    }
}
