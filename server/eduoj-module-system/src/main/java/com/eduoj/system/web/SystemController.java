package com.eduoj.system.web;

import com.eduoj.common.api.ApiResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

import static com.eduoj.common.api.ApiResponse.ok;

/**
 * 06 系统管理接口。P0 仅提供 /api/system/config stub 返回默认值,让超管首页能渲染;
 * 真实配置读写、配置历史、安全策略等按 06 文档 §4.3 逐项实现。
 */
@RestController
@RequestMapping("/api/system")
public class SystemController {

    /**
     * TODO 真实实现读取 06 §3.1 SystemConfig;先返回前端 SystemData 所需的默认结构。
     * 前端期望形状:{ config:{siteName,subtitle,maintenance,...}, judgeNodes:[], auditLogs:[], backups:[] }
     */
    @GetMapping("/config")
    @SuppressWarnings("unchecked")
    public ApiResponse<Map<String, Object>> getConfig() {
        Map<String, Object> config = new java.util.LinkedHashMap<>();
        config.put("siteName", "EduOJ 在线评测平台");
        config.put("subtitle", "高校在线评测与教学一体化平台");
        config.put("maintenance", false);
        config.put("openRegister", false);
        config.put("ssoEnabled", false);
        config.put("force2fa", false);
        config.put("submitLimitPerMinute", 30);
        config.put("maxSessions", 3);
        return ok(Map.of("config", config,
                "judgeNodes", java.util.List.of(),
                "auditLogs", java.util.List.of(),
                "backups", java.util.List.of()));
    }

    @GetMapping("/health")
    public ApiResponse<Map<String, Object>> health() {
        return ok(Map.of("status", "ok"));
    }
}
