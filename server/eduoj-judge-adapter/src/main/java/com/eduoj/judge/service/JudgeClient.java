package com.eduoj.judge.service;

import com.eduoj.judge.config.JudgeProperties;
import com.eduoj.judge.model.LanguageConfig;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestTemplate;

import java.util.*;

/**
 * go-judge HTTP API 客户端。
 * <p>
 * 分离编译和运行：
 * - compile()：编译源码，base64 编码二进制，返回文本（JSON 安全）
 * - run()：传 base64 二进制 + 输入，go-judge 仅测量运行时间/内存
 */
@Slf4j
@Component
public class JudgeClient {

    private final JudgeProperties props;
    private final RestTemplate rest;

    public JudgeClient(JudgeProperties props) {
        this.props = props;
        // 配置超时防止请求永久挂起
        var factory = new org.springframework.http.client.SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(java.time.Duration.ofSeconds(5));
        factory.setReadTimeout(java.time.Duration.ofSeconds(props.getTimeoutSeconds()));
        this.rest = new RestTemplate(factory);
    }

    public record CmdResult(String status, int exitStatus, long time, long memory,
                            Map<String, String> files) {
        public String stdout() { return files != null ? files.getOrDefault("stdout", "") : ""; }
        public String stderr() { return files != null ? files.getOrDefault("stderr", "") : ""; }
        public String verdict() {
            return switch (status) {
                case "Accepted" -> null;
                case "Time Limit Exceeded" -> "TLE";
                case "Memory Limit Exceeded" -> "MLE";
                case "Output Limit Exceeded" -> "OLE";
                case "Dangerous Syscall", "Internal Error" -> "SE";
                default -> exitStatus != 0 ? "RE" : null;
            };
        }
    }

    /** 编译结果：成功时 binaryB64 非空；失败时 error 非空 */
    public record CompileResult(String binaryB64, String error) {}

    // ── 编译/运行的限制 ──
    private static final long COMPILE_CPU_NS = 30_000_000_000L;   // 30s
    private static final int COMPILE_MEM_BYTES = 512 * 1024 * 1024; // 512MB

    /**
     * 编译源码，返回 base64 编码的二进制。
     * 沙箱内：解码源码 → 编译 → base64 编码二进制 → copyOut 文本返回（JSON 安全）
     */
    @SuppressWarnings("unchecked")
    public CompileResult compile(String sourceCode, LanguageConfig lang) {
        String srcB64 = Base64.getEncoder().encodeToString(
                sourceCode.getBytes(java.nio.charset.StandardCharsets.UTF_8));
        String srcPath = lang.sourcePath();
        String binPath = lang.binaryPath();
        String binB64Path = binPath + ".b64";
        String compileCmd = lang.compile()
                .replace("{sourceFile}", srcPath)
                .replace("{binaryFile}", binPath);

        String script = "echo '" + srcB64 + "' | base64 -d > " + srcPath
                + " && " + compileCmd + " 2>/tmp/compile.err"
                + " || (cat /tmp/compile.err 1>&2; exit 1)"
                + " && base64 " + binPath + " > " + binB64Path
                + " && echo COMPILE_OK";

        CmdResult r = execute(script, COMPILE_CPU_NS, COMPILE_MEM_BYTES,
                List.of("stdout", "stderr", binB64Path));

        if (r.exitStatus() != 0) {
            String err = r.stderr().isBlank() ? r.stdout() : r.stderr();
            return new CompileResult(null, err != null ? err : "编译失败");
        }

        String binaryB64 = r.files() != null ? r.files().get(binB64Path) : null;
        if (binaryB64 == null || binaryB64.isBlank()) {
            return new CompileResult(null, "编译成功但获取二进制失败");
        }
        // 去掉 base64 命令的换行
        binaryB64 = binaryB64.replaceAll("\\s+", "");
        return new CompileResult(binaryB64, null);
    }

    /**
     * 运行预编译的二进制。
     * 沙箱内：解码二进制 → 解码输入 → pipe 运行
     * go-judge 仅测量此次运行的 CPU 时间和内存，不含编译。
     */
    @SuppressWarnings("unchecked")
    public CmdResult run(String binaryB64, LanguageConfig lang, String input,
                          long cpuLimitNs, int memoryLimitBytes) {
        String inputB64 = Base64.getEncoder().encodeToString(
                input.getBytes(java.nio.charset.StandardCharsets.UTF_8));
        String binPath = lang.binaryPath();
        String srcPath = lang.sourcePath();

        String script;
        if (lang.needsCompile()) {
            String runCmd = lang.run().replace("{binaryFile}", binPath);
            script = "echo '" + binaryB64 + "' | base64 -d > " + binPath
                    + " && chmod +x " + binPath
                    + " && echo '" + inputB64 + "' | base64 -d | " + runCmd;
        } else {
            // 解释型语言：binaryB64 实际是源码的 base64
            script = "echo '" + binaryB64 + "' | base64 -d > " + srcPath
                    + " && echo '" + inputB64 + "' | base64 -d | "
                    + lang.run().replace("{sourceFile}", srcPath);
        }

        return execute(script, cpuLimitNs, memoryLimitBytes, List.of("stdout", "stderr"));
    }

    /** 原始单命令执行（用于编译步骤） */
    @SuppressWarnings("unchecked")
    private CmdResult execute(String shellCmd, long cpuLimitNs, int memoryLimitBytes,
                               List<String> copyOut) {
        Map<String, Object> cmd = new LinkedHashMap<>();
        cmd.put("args", List.of("/bin/sh", "-c", shellCmd));
        cmd.put("env", List.of("PATH=/usr/bin:/bin:/usr/local/bin"));
        cmd.put("files", List.of(
                Map.of("content", ""),
                Map.of("name", "stdout", "max", 10485760),
                Map.of("name", "stderr", "max", 10485760)
        ));
        cmd.put("cpuLimit", cpuLimitNs);
        cmd.put("memoryLimit", memoryLimitBytes);
        cmd.put("procLimit", 50);
        cmd.put("copyIn", Map.of());
        cmd.put("copyOut", copyOut);
        cmd.put("copyOutCached", List.of());

        Map<String, Object> req = Map.of("cmd", List.of(cmd));
        String url = props.getEndpoint() + "/run";
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);

        try {
            Map<String, Object>[] resp = rest.postForObject(
                    url, new HttpEntity<>(req, headers), Map[].class);
            if (resp == null || resp.length == 0) {
                return new CmdResult("Internal Error", -1, 0, 0, Map.of());
            }
            Map<String, Object> r = resp[0];
            return new CmdResult(
                    (String) r.getOrDefault("status", "Internal Error"),
                    (int) r.getOrDefault("exitStatus", -1),
                    ((Number) r.getOrDefault("time", 0)).longValue(),
                    ((Number) r.getOrDefault("memory", 0)).longValue(),
                    (Map<String, String>) r.getOrDefault("files", Map.of())
            );
        } catch (Exception e) {
            log.error("go-judge call failed: {}", e.getMessage());
            return new CmdResult("Internal Error", -1, 0, 0, Map.of());
        }
    }
}
