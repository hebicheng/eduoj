package com.eduoj.system.web;

import com.eduoj.common.api.ApiResponse;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.common.security.Capability;
import com.eduoj.infra.audit.AuditService;
import com.eduoj.infra.audit.IpHashUtil;
import com.eduoj.infra.audit.entity.AuditLogEntity;
import com.eduoj.infra.mail.MailService;
import com.eduoj.infra.mail.MailTemplate;
import com.eduoj.infra.system.SystemConfigService;
import com.eduoj.system.mapper.SystemStatsMapper;
import com.eduoj.system.service.JudgeProbe;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.amqp.rabbit.core.RabbitAdmin;
import org.springframework.amqp.core.QueueInformation;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 06 系统管理：站点/账号/安全/邮件/评测机状态/危险操作/审计。
 * 全部接口仅超级管理员（Capability.SYSTEM_CONFIG_MANAGE）。
 */
@Slf4j
@RestController
@RequestMapping("/api/system")
@RequiredArgsConstructor
public class SystemController {

    /** 评测队列名（与 submission 模块 AmqpConfig 一致；避免 system→submission 依赖，此处常量对齐） */
    private static final String SUBMIT_QUEUE = "judge.submit.queue";
    private static final String RUN_QUEUE = "judge.run.queue";
    private static final String DLQ = "judge.dlx.queue";

    private final SystemConfigService configService;
    private final AuditService auditService;
    private final SystemStatsMapper statsMapper;
    private final RabbitAdmin rabbitAdmin;
    private final MailService mailService;
    private final JudgeProbe judgeProbe;
    private final ObjectMapper objectMapper;
    private final org.springframework.data.redis.core.StringRedisTemplate redis;

    @Value("${eduoj.security.audit-ip-hash-secret:}")
    private String ipHashSecret;

    // ── 权限 ──

    private void requireSystemAdmin(AuthPrincipal me) {
        if (me == null) throw ApiException.unauthorized();
        if (!me.can(Capability.SYSTEM_CONFIG_MANAGE)) {
            throw ApiException.forbidden("仅超级管理员可管理系统设置");
        }
    }

    private String ipHash(HttpServletRequest request) {
        return IpHashUtil.hash(ipHashSecret, clientIp(request));
    }

    private String clientIp(HttpServletRequest request) {
        String xff = request.getHeader("X-Forwarded-For");
        if (xff != null && !xff.isBlank()) {
            int comma = xff.indexOf(',');
            return (comma > 0 ? xff.substring(0, comma) : xff).trim();
        }
        return request.getRemoteAddr();
    }

    private String roleOf(AuthPrincipal me) {
        if (me == null || me.roles() == null || me.roles().isEmpty()) return "SUPER";
        return me.roles().get(0).toUpperCase();
    }

    // ── 配置 ──

    /** 站点公开信息（匿名可访问）：登录页/菜单栏品牌、副标题、备案版权、维护模式、开放注册开关 */
    @GetMapping("/public")
    public ApiResponse<Map<String, Object>> publicSite() {
        Map<String, Object> site = configService.getGroup(SystemConfigService.GROUP_SITE);
        Map<String, Object> view = new LinkedHashMap<>();
        for (String key : List.of("siteName", "subtitle", "logoUrl", "faviconUrl",
                "maintenance", "maintenanceNotice", "icp", "copyright")) {
            if (site.containsKey(key)) view.put(key, site.get(key));
        }
        // 开放注册开关：前端据此决定是否展示注册入口（后端 register 仍强制校验，此处仅 UI 提示）
        view.put("openRegister", configService.getBool(SystemConfigService.GROUP_ACCOUNT, "openRegister"));
        // 密码最小强度：前端注册/重置/改密表单据此做与后端一致的本地校验与提示（默认 medium）
        view.put("passwordMinStrength", configService.getString(SystemConfigService.GROUP_SECURITY, "passwordMinStrength"));
        return ApiResponse.ok(view);
    }

    /**
     * 全量配置 + 最近审计 + 备份占位。
     * mail 组不回显授权码，仅返回 hasPassword。
     */
    @GetMapping("/config")
    public ApiResponse<Map<String, Object>> getConfig(@AuthenticationPrincipal AuthPrincipal me) {
        requireSystemAdmin(me);
        Map<String, Object> config = configService.getConfig();
        Map<String, Object> view = new LinkedHashMap<>(config);
        Map<String, Object> mailView = new LinkedHashMap<>(configService.getGroup(SystemConfigService.GROUP_MAIL));
        mailView.remove("password");
        mailView.put("hasPassword", configService.mailPasswordConfigured());
        view.put(SystemConfigService.GROUP_MAIL, mailView);
        List<Map<String, Object>> auditLogs = auditService.recent(5).stream().map(this::auditView).toList();
        return ApiResponse.ok(Map.of("config", view, "auditLogs", auditLogs));
    }

    /** 保存配置（白名单 + 类型校验 + 按字段审计）；返回保存后的全量视图 */
    @PatchMapping("/config")
    public ApiResponse<Map<String, Object>> saveConfig(@AuthenticationPrincipal AuthPrincipal me,
                                                       @RequestBody Map<String, Object> patch,
                                                       HttpServletRequest request) {
        requireSystemAdmin(me);
        configService.updateGroups(me.userId(), roleOf(me), patch, ipHash(request));
        return getConfig(me);
    }

    // ── 评测机状态 ──

    /** 评测机聚合状态：节点健康（Redis，由 JudgerHealthPoller 每 10s 刷新）+ MQ 队列深度 + DB 待判提交数 */
    @GetMapping("/judge-nodes")
    public ApiResponse<Map<String, Object>> judgeNodes(@AuthenticationPrincipal AuthPrincipal me) {
        requireSystemAdmin(me);
        Map<String, Object> node = readJudgerNode();
        List<Map<String, Object>> nodes = new ArrayList<>();
        if (node != null) nodes.add(node);
        return ApiResponse.ok(Map.of(
                "judgeNodes", nodes,
                "queueStats", Map.of(
                        "submitDepth", queueDepth(SUBMIT_QUEUE),
                        "runDepth", queueDepth(RUN_QUEUE),
                        "dlqDepth", queueDepth(DLQ)),
                "pendingSubmissions", statsMapper.countPendingSubmissions()));
    }

    /** 测试连接（对 judger 发起一次真实健康检查） */
    @PostMapping("/judge-nodes/{id}/test")
    public ApiResponse<Map<String, Object>> testJudgeNode(@AuthenticationPrincipal AuthPrincipal me,
                                                          @PathVariable String id,
                                                          HttpServletRequest request) {
        requireSystemAdmin(me);
        if (!"judger".equals(id)) {
            throw ApiException.notFound("评测节点不存在");
        }
        Map<String, Object> result = judgeProbe.testJudger();
        auditService.log(me.userId(), roleOf(me), AuditService.ACTION_JUDGE_TEST,
                "judge_node", id, Map.of("ok", result.get("ok")), ipHash(request));
        return ApiResponse.ok(result);
    }

    // ── 邮件 ──

    /** 用当前配置发送测试邮件（正文带 siteUrl 链接，一次验证 SMTP + 站点地址） */
    @PostMapping("/mail/test")
    public ApiResponse<Map<String, Object>> testMail(@AuthenticationPrincipal AuthPrincipal me,
                                                     @RequestBody Map<String, Object> body,
                                                     HttpServletRequest request) {
        requireSystemAdmin(me);
        String to = body.get("to") == null ? "" : String.valueOf(body.get("to")).trim();
        if (to.isBlank()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "请填写测试收件邮箱");
        }
        String host = configService.getString(SystemConfigService.GROUP_MAIL, "host");
        if (host.isBlank()) {
            throw new ApiException(ErrorCode.CONFLICT, "SMTP 服务器尚未配置，无法发送测试邮件");
        }
        String siteName = configService.getString(SystemConfigService.GROUP_SITE, "siteName");
        String siteUrl = configService.getString(SystemConfigService.GROUP_SITE, "siteUrl").trim();
        String html = MailTemplate.test(siteName, siteUrl, siteUrl);
        MailService.SendResult result = mailService.trySend(mailSettings(), to, "【" + siteName + "】邮件配置测试", html);
        auditService.log(me.userId(), roleOf(me), AuditService.ACTION_MAIL_TEST,
                "mail", "test", Map.of("to", to, "ok", result.ok()), ipHash(request));
        return ApiResponse.ok(Map.of("ok", result.ok(), "message", result.message()));
    }

    // ── 危险操作（需二次确认 confirm=true + 审计） ──

    /** 清空评测队列：丢弃所有待判任务，运行中任务不受影响 */
    @PostMapping("/queue/clear")
    public ApiResponse<Map<String, Object>> clearQueue(@AuthenticationPrincipal AuthPrincipal me,
                                                       @RequestBody Map<String, Object> body,
                                                       HttpServletRequest request) {
        requireSystemAdmin(me);
        requireConfirm(body);
        int cleared = 0;
        for (String queue : List.of(SUBMIT_QUEUE, RUN_QUEUE)) {
            try {
                cleared += rabbitAdmin.purgeQueue(queue);
            } catch (Exception e) {
                log.warn("purge queue {} failed: {}", queue, e.getMessage());
            }
        }
        auditService.log(me.userId(), roleOf(me), AuditService.ACTION_QUEUE_CLEAR,
                "judge_queue", "all", Map.of("cleared", cleared), ipHash(request));
        return ApiResponse.ok(Map.of("cleared", cleared));
    }

    /** 重置全站 Rating 为初始值（1500）；历史比赛记录保留 */
    @PostMapping("/rating/reset")
    public ApiResponse<Map<String, Object>> resetRating(@AuthenticationPrincipal AuthPrincipal me,
                                                        @RequestBody Map<String, Object> body,
                                                        HttpServletRequest request) {
        requireSystemAdmin(me);
        requireConfirm(body);
        int affected = statsMapper.resetAllRatings();
        auditService.log(me.userId(), roleOf(me), AuditService.ACTION_RATING_RESET,
                "users", "all", Map.of("affected", affected), ipHash(request));
        return ApiResponse.ok(Map.of("affected", affected));
    }

    // ── 审计日志 / 配置历史 ──

    @GetMapping("/audit-logs")
    public ApiResponse<Map<String, Object>> auditLogs(@AuthenticationPrincipal AuthPrincipal me,
                                                      @RequestParam(name = "action", required = false) String action,
                                                      @RequestParam(name = "objectType", required = false) String objectType,
                                                      @RequestParam(name = "pageNo", defaultValue = "1") int pageNo,
                                                      @RequestParam(name = "pageSize", defaultValue = "20") int pageSize) {
        requireSystemAdmin(me);
        int size = Math.min(Math.max(pageSize, 1), 100);
        int page = Math.max(pageNo, 1);
        AuditService.AuditPage result = auditService.page(action, objectType, page, size);
        return ApiResponse.ok(Map.of(
                "list", result.list().stream().map(this::auditView).toList(),
                "total", result.total(),
                "pageNo", page, "pageSize", size));
    }

    // ── 私有 ──

    /**
     * 读 judger 节点状态（JudgerHealthPoller 每 10s 写 Redis，TTL 15s）。
     * 缓存不存在 = 轮询尚未写入（应用刚启动）或超时未刷新，前端按未知/离线兜底。
     */
    @SuppressWarnings("unchecked")
    private Map<String, Object> readJudgerNode() {
        try {
            String json = redis.opsForValue().get("judge:node:judger");
            if (json == null) return null;
            return objectMapper.readValue(json, Map.class);
        } catch (Exception e) {
            log.warn("read judger node from redis failed: {}", e.getMessage());
            return null;
        }
    }

    private long queueDepth(String queue) {
        try {
            QueueInformation info = rabbitAdmin.getQueueInfo(queue);
            return info == null ? -1 : info.getMessageCount();
        } catch (Exception e) {
            return -1;
        }
    }

    private void requireConfirm(Map<String, Object> body) {
        if (body == null || !Boolean.TRUE.equals(body.get("confirm"))) {
            throw new ApiException(ErrorCode.CONFIRMATION_REQUIRED, "危险操作需要二次确认（confirm=true）");
        }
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

    private Map<String, Object> auditView(AuditLogEntity e) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", e.getId());
        m.put("actorId", e.getActorId());
        m.put("actorRole", e.getActorRole());
        m.put("action", e.getAction());
        m.put("objectType", e.getObjectType());
        m.put("objectId", e.getObjectId());
        m.put("detail", e.getDetail());
        m.put("ipHash", e.getIpHash());
        m.put("createdAt", e.getCreatedAt() == null ? null : e.getCreatedAt().toString());
        return m;
    }
}
