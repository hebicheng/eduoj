package com.eduoj.infra.system;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.infra.audit.AuditService;
import com.eduoj.infra.system.entity.SystemConfigEntity;
import com.eduoj.infra.system.mapper.SystemConfigMapper;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

/**
 * 平台配置读写服务（06 §3.1 SystemConfig）。
 * <p>
 * - 存储：system_configs 表按分组 key 存 jsonb（site / account / security / mail）
 * - 缓存：Redis system:config（整包），保存后立即失效；兜底 TTL 1h 防缓存泄漏
 * - 读：DB + 默认值合并（新增字段由默认值兜底，老库无需迁移）
 * - 写：白名单字段 + 类型校验 + 按字段 diff 写审计日志
 * <p>
 * 授权码按用户决策明文存储（前端掩码交互：不回显、PATCH 留空=不变）。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class SystemConfigService {

    public static final String GROUP_SITE = "site";
    public static final String GROUP_ACCOUNT = "account";
    public static final String GROUP_SECURITY = "security";
    public static final String GROUP_MAIL = "mail";
    public static final String GROUP_JUDGE = "judge";
    private static final List<String> GROUPS = List.of(GROUP_SITE, GROUP_ACCOUNT, GROUP_SECURITY, GROUP_MAIL, GROUP_JUDGE);

    private static final String CACHE_KEY = "system:config";
    private static final long CACHE_FALLBACK_TTL_SECONDS = 3600;

    /** 字段类型：bool / int / string / stringList */
    private static final Map<String, Map<String, String>> FIELD_TYPES = Map.of(
            GROUP_SITE, Map.of(
                    "siteName", "string", "subtitle", "string", "siteUrl", "string",
                    "logoUrl", "string", "faviconUrl", "string",
                    "maintenance", "bool", "maintenanceNotice", "string",
                    "icp", "string", "copyright", "string"),
            GROUP_ACCOUNT, Map.of(
                    "openRegister", "bool", "registerDomainWhitelist", "stringList",
                    "defaultRole", "string", "maxSessions", "int",
                    "ssoEnabled", "bool", "requireEmailActivation", "bool"),
            GROUP_SECURITY, Map.of(
                    "submitLimitEnabled", "bool", "submitLimitPerMinute", "int",
                    "cooldownBaseSeconds", "int", "cooldownMaxSeconds", "int",
                    "loginFailLockEnabled", "bool", "loginFailThreshold", "int",
                    "loginFailLockMinutes", "int", "passwordMinStrength", "string"),
            GROUP_MAIL, Map.of(
                    "enabled", "bool", "host", "string", "port", "int",
                    "encryption", "string", "username", "string", "password", "string",
                    "fromName", "string", "timeoutSeconds", "int"),
            GROUP_JUDGE, Map.of(
                    // 系统默认判题返回粒度（docs/02 §4.4 三层裁决兜底层）：题目 reportMode=inherit 且活动未配置时使用
                    "judgeReportModeDefault", "string"));

    /** 出厂默认值（与前端原型一致 + 安全策略默认开启） */
    private static final Map<String, Map<String, Object>> DEFAULTS = Map.of(
            GROUP_SITE, mapOf(
                    "siteName", "EduOJ 在线评测平台",
                    "subtitle", "高校在线评测与教学一体化平台",
                    "siteUrl", "",
                    "logoUrl", "", "faviconUrl", "",
                    "maintenance", false, "maintenanceNotice", "",
                    "icp", "", "copyright", ""),
            GROUP_ACCOUNT, mapOf(
                    "openRegister", false,
                    "registerDomainWhitelist", new ArrayList<String>(),
                    "defaultRole", "USER",   // 注册默认角色：Role 枚举（学生=USER / 教师=TEACHER）
                    "maxSessions", 3,
                    "ssoEnabled", false,
                    "requireEmailActivation", false),
            GROUP_SECURITY, mapOf(
                    "submitLimitEnabled", true, "submitLimitPerMinute", 30,
                    "cooldownBaseSeconds", 15, "cooldownMaxSeconds", 300,
                    "loginFailLockEnabled", true, "loginFailThreshold", 5,
                    "loginFailLockMinutes", 15,
                    "passwordMinStrength", "medium"),
            GROUP_MAIL, mapOf(
                    "enabled", false, "host", "", "port", 465,
                    "encryption", "TLS", "username", "", "password", "",
                    "fromName", "", "timeoutSeconds", 10),
            GROUP_JUDGE, mapOf(
                    "judgeReportModeDefault", "realtime"));

    private final SystemConfigMapper systemConfigMapper;
    private final StringRedisTemplate redis;
    private final ObjectMapper objectMapper;
    private final AuditService auditService;

    private static Map<String, Object> mapOf(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) m.put((String) kv[i], kv[i + 1]);
        return m;
    }

    // ── 读 ──

    /** 全量配置（嵌套分组 Map），Redis 缓存 */
    public Map<String, Object> getConfig() {
        String cached = redis.opsForValue().get(CACHE_KEY);
        if (cached != null) {
            try {
                return objectMapper.readValue(cached, new TypeReference<LinkedHashMap<String, Object>>() {});
            } catch (Exception e) {
                log.warn("system:config cache parse failed, fallback to db: {}", e.getMessage());
            }
        }
        Map<String, Object> config = new LinkedHashMap<>();
        for (String g : GROUPS) config.put(g, loadGroup(g));
        try {
            redis.opsForValue().set(CACHE_KEY, objectMapper.writeValueAsString(config),
                    java.time.Duration.ofSeconds(CACHE_FALLBACK_TTL_SECONDS));
        } catch (Exception e) {
            log.warn("system:config cache write failed: {}", e.getMessage());
        }
        return config;
    }

    /** 单分组（DB 值合并默认值） */
    public Map<String, Object> getGroup(String group) {
        @SuppressWarnings("unchecked")
        Map<String, Object> all = (Map<String, Object>) getConfig().get(group);
        return all == null ? Map.of() : all;
    }

    public boolean getBool(String group, String field) {
        Object v = getGroup(group).get(field);
        return Boolean.TRUE.equals(v);
    }

    public int getInt(String group, String field) {
        Object v = getGroup(group).get(field);
        return v instanceof Number n ? n.intValue() : 0;
    }

    public String getString(String group, String field) {
        Object v = getGroup(group).get(field);
        return v == null ? "" : String.valueOf(v);
    }

    @SuppressWarnings("unchecked")
    public List<String> getStringList(String group, String field) {
        Object v = getGroup(group).get(field);
        return v instanceof List<?> list ? (List<String>) list : List.of();
    }

    // ── 写 ──

    /**
     * 保存配置（白名单 + 类型校验 + 按字段 diff 审计）。
     *
     * @param patch 分组 → 字段值（可部分字段）
     * @return 实际变更后的分组（与入参对应的分组全量）
     */
    public Map<String, Object> updateGroups(Long actorId, String actorRole, Map<String, Object> patch, String ipHash) {
        if (patch == null || patch.isEmpty()) return Map.of();
        Map<String, Object> changed = new LinkedHashMap<>();
        for (String group : patch.keySet()) {
            if (!DEFAULTS.containsKey(group)) {
                throw new ApiException(ErrorCode.VALIDATION_FAILED, "未知配置分组：" + group);
            }
            Object raw = patch.get(group);
            if (!(raw instanceof Map<?, ?> incomingMap)) {
                throw new ApiException(ErrorCode.VALIDATION_FAILED, "配置分组 " + group + " 格式错误");
            }
            Map<String, Object> incoming = new LinkedHashMap<>();
            for (Map.Entry<?, ?> e : incomingMap.entrySet()) incoming.put(String.valueOf(e.getKey()), e.getValue());

            Map<String, Object> current = new LinkedHashMap<>(loadGroup(group));
            Map<String, Object> diffs = new LinkedHashMap<>();
            for (Map.Entry<String, Object> e : incoming.entrySet()) {
                String field = e.getKey();
                String type = FIELD_TYPES.getOrDefault(group, Map.of()).get(field);
                if (type == null) continue; // 白名单外字段静默忽略（防止注入额外键）
                // 授权码留空 = 不变（前端掩码交互）
                if (GROUP_MAIL.equals(group) && "password".equals(field)
                        && (e.getValue() == null || String.valueOf(e.getValue()).isBlank())) {
                    continue;
                }
                Object coerced = coerce(type, e.getValue(), group, field);
                Object oldVal = current.get(field);
                if (!Objects.equals(oldVal, coerced)) {
                    current.put(field, coerced);
                    diffs.put(field, Map.of("before", oldVal == null ? "" : oldVal, "after", coerced));
                }
            }
            if (!diffs.isEmpty()) {
                saveGroup(group, current, actorId);
                for (Map.Entry<String, Object> d : diffs.entrySet()) {
                    auditService.log(actorId, actorRole, AuditService.ACTION_CONFIG_UPDATE,
                            "system_config", group + "." + d.getKey(),
                            new LinkedHashMap<>(Map.of("group", group, "field", d.getKey(), "change", d.getValue())),
                            ipHash);
                }
                changed.put(group, current);
            }
        }
        if (!changed.isEmpty()) redis.delete(CACHE_KEY);
        return changed;
    }

    /** 仅内部使用：不经过审计/缓存的原子写（如 DevDataInitializer） */
    public void seedGroup(String group, Map<String, Object> value) {
        if (systemConfigMapper.selectById(group) == null) saveGroup(group, value, null);
    }

    // ── 私有 ──

    private Map<String, Object> loadGroup(String group) {
        SystemConfigEntity row = systemConfigMapper.selectById(group);
        Map<String, Object> defaults = DEFAULTS.getOrDefault(group, Map.of());
        if (row == null || row.getValue() == null) return new LinkedHashMap<>(defaults);
        Map<String, Object> merged = new LinkedHashMap<>(defaults);
        merged.putAll(row.getValue());
        return merged;
    }

    private void saveGroup(String group, Map<String, Object> value, Long actorId) {
        SystemConfigEntity row = systemConfigMapper.selectById(group);
        if (row == null) {
            row = new SystemConfigEntity();
            row.setKey(group);
            row.setValue(value);
            row.setUpdatedBy(actorId);
            row.setUpdatedAt(OffsetDateTime.now());
            systemConfigMapper.insert(row);
        } else {
            row.setValue(value);
            row.setUpdatedBy(actorId);
            row.setUpdatedAt(OffsetDateTime.now());
            systemConfigMapper.updateById(row);
        }
    }

    private Object coerce(String type, Object value, String group, String field) {
        try {
            return switch (type) {
                case "bool" -> Boolean.parseBoolean(String.valueOf(value));
                case "int" -> {
                    if (value instanceof Number n) {
                        int v = n.intValue();
                        if (v < 0) throw new IllegalArgumentException("不能为负数");
                        yield v;
                    }
                    int v = Integer.parseInt(String.valueOf(value).trim());
                    if (v < 0) throw new IllegalArgumentException("不能为负数");
                    yield v;
                }
                case "string" -> {
                    String s = value == null ? "" : String.valueOf(value);
                    // 密码最小强度枚举校验：只允许 medium / strong（未知值会破坏前端下拉与提示一致）
                    if (GROUP_SECURITY.equals(group) && "passwordMinStrength".equals(field)
                            && !"medium".equals(s) && !"strong".equals(s)) {
                        throw new IllegalArgumentException("仅支持 medium / strong");
                    }
                    // 判题返回粒度枚举校验：只允许 realtime / batch
                    if (GROUP_JUDGE.equals(group) && "judgeReportModeDefault".equals(field)
                            && !"realtime".equals(s) && !"batch".equals(s)) {
                        throw new IllegalArgumentException("仅支持 realtime / batch");
                    }
                    yield s;
                }
                case "stringList" -> {
                    if (value instanceof List<?> list) {
                        List<String> out = new ArrayList<>();
                        for (Object o : list) {
                            String s = String.valueOf(o).trim();
                            if (!s.isEmpty() && !out.contains(s)) out.add(s);
                        }
                        yield out;
                    }
                    throw new IllegalArgumentException("应为字符串数组");
                }
                default -> throw new IllegalArgumentException("未知类型");
            };
        } catch (IllegalArgumentException e) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "配置项 " + group + "." + field + " 非法：" + e.getMessage());
        }
    }

    /** 供 SystemController 组装视图：授权码是否已配置（不回显明文） */
    public boolean mailPasswordConfigured() {
        String pwd = getString(GROUP_MAIL, "password");
        return pwd != null && !pwd.isBlank();
    }
}
