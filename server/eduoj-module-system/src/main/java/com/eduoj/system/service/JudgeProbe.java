package com.eduoj.system.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 评测机连接探测（06 评测机状态-测试连接）。
 * 直接读 application.yml 的 eduoj.judge.* 配置（与 judge-adapter 一致），不依赖判题模块。
 */
@Component
public class JudgeProbe {

    private final ObjectMapper objectMapper = new ObjectMapper();

    @Value("${eduoj.judge.judger-endpoint:}")
    private String judgerEndpoint;

    @Value("${eduoj.judge.judger-token:}")
    private String judgerToken;

    /** 对 oj-judger 执行一次健康检查（GET /api/health），返回 {ok, latencyMs, message?, health?} */
    public Map<String, Object> testJudger() {
        long start = System.currentTimeMillis();
        Map<String, Object> result = new LinkedHashMap<>();
        try {
            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create(judgerEndpoint + "/api/health"))
                    .timeout(Duration.ofSeconds(5))
                    .header("Authorization", "Bearer " + judgerToken)
                    .GET()
                    .build();
            HttpResponse<String> response = HttpClient.newBuilder()
                    .connectTimeout(Duration.ofSeconds(3))
                    .build()
                    .send(request, HttpResponse.BodyHandlers.ofString());
            result.put("latencyMs", System.currentTimeMillis() - start);
            if (response.statusCode() == 200) {
                result.put("ok", true);
                result.put("health", objectMapper.readValue(response.body(), Map.class));
            } else {
                result.put("ok", false);
                result.put("message", "HTTP " + response.statusCode());
            }
        } catch (Exception e) {
            result.put("ok", false);
            result.put("latencyMs", System.currentTimeMillis() - start);
            String msg = e.getMessage();
            result.put("message", msg == null || msg.isBlank() ? "连接失败" : (msg.length() > 120 ? msg.substring(0, 120) : msg));
        }
        return result;
    }
}
