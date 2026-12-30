package com.eduoj.judge.service;

import com.eduoj.judge.config.JudgeProperties;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;

/**
 * oj-judger HTTP API 客户端。
 * <p>
 * 协议对接 08-判题服务设计文档 v1.1：
 * - POST /api/judge → SSE 流式消费
 * - POST /api/run → 控制台样例运行
 * - POST /api/testcase/upload → 测试用例上传
 * - DELETE /api/testcase/{tcId} → 测试用例删除
 * - GET /api/health → 健康检查
 */
@Slf4j
@Component
public class JudgerClient {

    private final JudgeProperties props;
    private final HttpClient httpClient;
    private final ObjectMapper objectMapper;

    // ── 断路器状态 ──
    private volatile boolean circuitOpen = false;
    private volatile long circuitOpenedAt = 0;
    private volatile int consecutiveFailures = 0;
    private static final int CIRCUIT_THRESHOLD = 5;      // 连续失败 5 次打开断路器
    private static final long CIRCUIT_RESET_MS = 30_000; // 30 秒后半开尝试

    public JudgerClient(JudgeProperties props, ObjectMapper objectMapper) {
        this.props = props;
        this.objectMapper = objectMapper;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(10))
                .build();
    }

    // ── 重试 + 断路器 ──

    /** 可重试操作的最大次数 */
    private static final int MAX_RETRIES = 2;
    /** 重试退避基数 (ms) */
    private static final long RETRY_BASE_DELAY_MS = 500;

    /**
     * 带重试和断路器的操作执行器。
     * 断路器打开时快速失败，不浪费资源。
     */
    private <T> T withRetry(RetryableOperation<T> op, String opName) throws IOException, InterruptedException {
        // 断路器检查
        if (circuitOpen) {
            if (System.currentTimeMillis() - circuitOpenedAt > CIRCUIT_RESET_MS) {
                // 半开：允许一次尝试
                log.info("Circuit HALF-OPEN for {}, attempting probe", props.getJudgerEndpoint());
            } else {
                throw new IOException("Circuit breaker OPEN for " + props.getJudgerEndpoint()
                        + " — " + opName + " rejected");
            }
        }

        IOException lastEx = null;
        for (int attempt = 0; attempt <= MAX_RETRIES; attempt++) {
            try {
                T result = op.execute();
                // 成功 → 重置断路器
                onSuccess();
                return result;
            } catch (IOException e) {
                lastEx = e;
                if (attempt < MAX_RETRIES) {
                    long delay = RETRY_BASE_DELAY_MS * (attempt + 1);
                    log.warn("{} attempt {}/{} failed: {}, retrying in {}ms",
                            opName, attempt + 1, MAX_RETRIES + 1, e.getMessage(), delay);
                    Thread.sleep(delay);
                }
            }
        }
        // 所有重试失败
        onFailure();
        throw lastEx;
    }

    private synchronized void onSuccess() {
        if (consecutiveFailures > 0) {
            log.info("Circuit RESET — {} is healthy again", props.getJudgerEndpoint());
        }
        consecutiveFailures = 0;
        circuitOpen = false;
    }

    private synchronized void onFailure() {
        consecutiveFailures++;
        if (consecutiveFailures >= CIRCUIT_THRESHOLD && !circuitOpen) {
            circuitOpen = true;
            circuitOpenedAt = System.currentTimeMillis();
            log.error("Circuit OPEN for {} after {} consecutive failures",
                    props.getJudgerEndpoint(), consecutiveFailures);
        }
    }

    @FunctionalInterface
    private interface RetryableOperation<T> {
        T execute() throws IOException, InterruptedException;
    }

    // ── SSE 事件类型 ──

    public enum EventType { status, testcase, final_ }

    public record SseEvent(EventType type, Map<String, Object> data) {}

    public record JudgeResult(
            String verdict,
            int totalTimeMs,
            int maxMemoryKb,
            String compileOutput,
            boolean compileError,
            String error,
            List<Map<String, Object>> testcases
    ) {}

    public record RunTestcase(String input, String expectedOutput) {}

    /**
     * SPJ 编译测试结果。verdict: OK / CE / SE。
     */
    public record SpjCompileResult(String verdict, String compileOutput) {}

    // ── 判题主接口 ──

    /**
     * 提交判题请求到 oj-judger，SSE 流式消费，返回汇总结果。
     *
     * @param tcId             测试数据 ID
     * @param submissionId     提交 ID
     * @param source           源代码
     * @param language         语言 key（如 cpp17, python3）
     * @param timeLimitMs      单测试点 CPU 时间限制(ms)，已由 OJ Backend 乘过系数
     * @param memoryLimitMb    单测试点内存限制(MB)，已加过额外内存
     * @param outputLimitKb    stdout 输出限制(KB)
     * @param stopOnFirstFailure 遇错是否短路
     * @param listener         SSE 事件监听器（realtime 模式逐点推送）
     * @return 判题汇总结果
     */
    /**
     * 提交判题请求到 oj-judger。
     * 注意：SSE 流式请求不支持重试（流是有状态的），但失败会更新断路器状态。
     */
    @SuppressWarnings("unchecked")
    public JudgeResult judge(
            String tcId, String submissionId, String source, String language,
            int timeLimitMs, int memoryLimitMb, int outputLimitKb,
            boolean stopOnFirstFailure, String checker, String spjLanguage, String spjSource,
            JudgeEventListener listener) throws IOException, InterruptedException {

        // 断路器快速失败检查
        if (circuitOpen && System.currentTimeMillis() - circuitOpenedAt <= CIRCUIT_RESET_MS) {
            throw new IOException("Circuit breaker OPEN for " + props.getJudgerEndpoint()
                    + " — judge rejected");
        }

        try {
            return doJudge(tcId, submissionId, source, language,
                    timeLimitMs, memoryLimitMb, outputLimitKb, stopOnFirstFailure,
                    checker, spjLanguage, spjSource, listener);
        } catch (IOException e) {
            onFailure();
            throw e;
        }
    }

    @SuppressWarnings("unchecked")
    private JudgeResult doJudge(
            String tcId, String submissionId, String source, String language,
            int timeLimitMs, int memoryLimitMb, int outputLimitKb,
            boolean stopOnFirstFailure,
            String checker, String spjLanguage, String spjSource,
            JudgeEventListener listener) throws IOException, InterruptedException {

        java.util.Map<String, Object> body = new java.util.LinkedHashMap<>();
        body.put("tcId", tcId);
        body.put("submissionId", submissionId);
        body.put("source", source);
        body.put("language", language);
        body.put("timeLimitMs", timeLimitMs);
        body.put("memoryLimitMb", memoryLimitMb);
        body.put("outputLimitKb", outputLimitKb > 0 ? outputLimitKb : 65536);
        body.put("stopOnFirstFailure", stopOnFirstFailure);
        if (checker != null && !checker.isBlank()) body.put("checker", checker);
        if (spjLanguage != null) body.put("spjLanguage", spjLanguage);
        if (spjSource != null) body.put("spjSource", spjSource);

        String jsonBody = objectMapper.writeValueAsString(body);
        String url = props.getJudgerEndpoint() + "/api/judge";

        HttpRequest request = HttpRequest.newBuilder()
                .uri(URI.create(url))
                .timeout(Duration.ofSeconds(props.getTimeoutSeconds()))
                .header("Content-Type", "application/json")
                .header("Authorization", "Bearer " + props.getJudgerToken())
                .POST(HttpRequest.BodyPublishers.ofString(jsonBody))
                .build();

        HttpResponse<java.io.InputStream> response = httpClient.send(
                request, HttpResponse.BodyHandlers.ofInputStream());

        return readStream(response, listener);
    }

    /**
     * 同步判题（无逐点监听器，仅等待 final 事件）。
     */
    public JudgeResult judgeSync(
            String tcId, String submissionId, String source, String language,
            int timeLimitMs, int memoryLimitMb, int outputLimitKb,
            boolean stopOnFirstFailure, String checker, String spjLanguage, String spjSource)
            throws IOException, InterruptedException {
        return judge(tcId, submissionId, source, language,
                timeLimitMs, memoryLimitMb, outputLimitKb, stopOnFirstFailure,
                checker, spjLanguage, spjSource, null);
    }

    // ── 控制台运行 ──

    /**
     * 提交控制台运行请求到 oj-judger。
     * 注意：SSE 流式请求不支持重试（流是有状态的），但失败会更新断路器状态。
     */
    public JudgeResult run(
            String runId, String source, String language, List<RunTestcase> testcases,
            String checker, String spjLanguage, String spjSource,
            int timeLimitMs, int memoryLimitMb, int outputLimitKb,
            JudgeEventListener listener) throws IOException, InterruptedException {

        if (circuitOpen && System.currentTimeMillis() - circuitOpenedAt <= CIRCUIT_RESET_MS) {
            throw new IOException("Circuit breaker OPEN for " + props.getJudgerEndpoint()
                    + " — run rejected");
        }

        try {
            return doRun(runId, source, language, testcases, checker, spjLanguage, spjSource,
                    timeLimitMs, memoryLimitMb, outputLimitKb, listener);
        } catch (IOException e) {
            onFailure();
            throw e;
        }
    }

    private JudgeResult doRun(
            String runId, String source, String language, List<RunTestcase> testcases,
            String checker, String spjLanguage, String spjSource,
            int timeLimitMs, int memoryLimitMb, int outputLimitKb,
            JudgeEventListener listener) throws IOException, InterruptedException {

        if (testcases == null || testcases.isEmpty()) {
            throw new IllegalArgumentException("testcases must not be empty");
        }

        List<Map<String, Object>> testcasePayload = new ArrayList<>();
        for (RunTestcase testcase : testcases) {
            Map<String, Object> item = new java.util.LinkedHashMap<>();
            item.put("input", testcase == null || testcase.input() == null ? "" : testcase.input());
            item.put("expectedOutput", testcase == null || testcase.expectedOutput() == null ? "" : testcase.expectedOutput());
            testcasePayload.add(item);
        }

        Map<String, Object> body = new java.util.LinkedHashMap<>();
        body.put("runId", runId);
        body.put("source", source);
        body.put("language", language);
        body.put("testcases", testcasePayload);
        body.put("checker", checker == null || checker.isBlank() ? "standard" : checker);
        if (spjLanguage != null) body.put("spjLanguage", spjLanguage);
        if (spjSource != null) body.put("spjSource", spjSource);
        body.put("timeLimitMs", timeLimitMs);
        body.put("memoryLimitMb", memoryLimitMb);
        body.put("outputLimitKb", outputLimitKb > 0 ? outputLimitKb : 65536);

        String jsonBody = objectMapper.writeValueAsString(body);
        String url = props.getJudgerEndpoint() + "/api/run";

        HttpRequest request = HttpRequest.newBuilder()
                .uri(URI.create(url))
                .timeout(Duration.ofSeconds(props.getTimeoutSeconds()))
                .header("Content-Type", "application/json")
                .header("Authorization", "Bearer " + props.getJudgerToken())
                .POST(HttpRequest.BodyPublishers.ofString(jsonBody))
                .build();

        HttpResponse<java.io.InputStream> response = httpClient.send(
                request, HttpResponse.BodyHandlers.ofInputStream());

        return readStream(response, listener);
    }

    public JudgeResult runSync(
            String runId, String source, String language, List<RunTestcase> testcases,
            String checker, String spjLanguage, String spjSource,
            int timeLimitMs, int memoryLimitMb, int outputLimitKb)
            throws IOException, InterruptedException {
        return run(runId, source, language, testcases, checker, spjLanguage, spjSource,
                timeLimitMs, memoryLimitMb, outputLimitKb, null);
    }

    // ── SPJ 编译测试 ──

    /**
     * 调用 oj-judger 的 POST /api/compile 编译 SPJ 代码，返回末事件 verdict/compileOutput。
     * 注意：SSE 流式请求不支持重试（流是有状态的），但失败会更新断路器状态。
     */
    public SpjCompileResult testSpjCompile(String source, String language)
            throws IOException, InterruptedException {
        if (source == null || source.isBlank()) {
            return new SpjCompileResult("SE", "SPJ source is empty");
        }
        if (circuitOpen && System.currentTimeMillis() - circuitOpenedAt <= CIRCUIT_RESET_MS) {
            return new SpjCompileResult("SE", "Circuit breaker OPEN for " + props.getJudgerEndpoint());
        }
        try {
            return doTestSpjCompile(source, language == null || language.isBlank() ? "cpp17" : language);
        } catch (IOException e) {
            onFailure();
            return new SpjCompileResult("SE", "oj-judger compile error: " + e.getMessage());
        }
    }

    private SpjCompileResult doTestSpjCompile(String source, String language) throws IOException, InterruptedException {
        Map<String, Object> body = new java.util.LinkedHashMap<>();
        body.put("source", source);
        body.put("language", language);

        String jsonBody = objectMapper.writeValueAsString(body);
        String url = props.getJudgerEndpoint() + "/api/compile";

        HttpRequest request = HttpRequest.newBuilder()
                .uri(URI.create(url))
                .timeout(Duration.ofSeconds(props.getTimeoutSeconds()))
                .header("Content-Type", "application/json")
                .header("Authorization", "Bearer " + props.getJudgerToken())
                .POST(HttpRequest.BodyPublishers.ofString(jsonBody))
                .build();

        HttpResponse<java.io.InputStream> response = httpClient.send(
                request, HttpResponse.BodyHandlers.ofInputStream());

        if (response.statusCode() != 200) {
            response.body().close();
            return new SpjCompileResult("SE", "oj-judger compile HTTP " + response.statusCode());
        }

        // 抓取末事件；复用 consumeSse 基元仅需判题结果占位（不用其返回值）
        SpjCompileResult[] holder = new SpjCompileResult[]{
                new SpjCompileResult("SSE", "no final event received")
        };
        readStream(response, new JudgeEventListener() {
            @Override public void onStatus(String judgeStatus, int done, int total) { }
            @Override public void onTestcase(Map<String, Object> testcase) { }
            @Override public void onFinal(String verdict, int totalTimeMs, int maxMemoryKb,
                                           String compileOutput, boolean compileError, String error,
                                           List<Map<String, Object>> testcases) {
                String v = (verdict == null || verdict.isBlank())
                        ? (compileError ? "CE" : "SE")
                        : verdict;
                holder[0] = new SpjCompileResult(
                        v,
                        compileOutput != null && !compileOutput.isBlank()
                                ? compileOutput
                                : (error != null ? error : ""));
            }
        });
        return holder[0];
    }

    // ── 测试用例管理 ──

    /**
     * 上传测试用例包到 oj-judger。
     */
    public Map<String, Object> uploadTestcase(
            String tcId, byte[] mateJson, Map<String, byte[]> files) throws IOException, InterruptedException {

        return withRetry(() -> {
            String boundary = "----JudgerUpload" + System.currentTimeMillis();
            var bodyBuilder = new java.io.ByteArrayOutputStream();

            writePart(bodyBuilder, boundary, "tcId", tcId.getBytes(), null);
            writePart(bodyBuilder, boundary, "mate.json", mateJson, "mate.json");
            for (var entry : files.entrySet()) {
                writePart(bodyBuilder, boundary, entry.getKey(), entry.getValue(), entry.getKey());
            }
            bodyBuilder.write(("--" + boundary + "--\r\n").getBytes());

            String url = props.getJudgerEndpoint() + "/api/testcase/upload";
            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .timeout(Duration.ofSeconds(30))
                    .header("Content-Type", "multipart/form-data; boundary=" + boundary)
                    .header("Authorization", "Bearer " + props.getJudgerToken())
                    .POST(HttpRequest.BodyPublishers.ofByteArray(bodyBuilder.toByteArray()))
                    .build();

            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200) {
                throw new IOException("upload testcase failed: " + response.body());
            }
            return objectMapper.readValue(response.body(), new TypeReference<Map<String, Object>>() {});
        }, "uploadTestcase(" + tcId + ")");
    }

    /**
     * 删除测试用例。
     */
    public boolean deleteTestcase(String tcId) throws IOException, InterruptedException {
        return withRetry(() -> {
            String url = props.getJudgerEndpoint() + "/api/testcase/" + tcId;
            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .timeout(Duration.ofSeconds(10))
                    .header("Authorization", "Bearer " + props.getJudgerToken())
                    .DELETE()
                    .build();

            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200 && response.statusCode() != 404) {
                throw new IOException("delete testcase failed: HTTP " + response.statusCode());
            }
            return response.statusCode() == 200;
        }, "deleteTestcase(" + tcId + ")");
    }

    /**
     * 健康检查。
     */
    public Map<String, Object> health() throws IOException, InterruptedException {
        return withRetry(() -> {
            String url = props.getJudgerEndpoint() + "/api/health";
            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .timeout(Duration.ofSeconds(5))
                    .GET()
                    .build();

            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200) {
                throw new IOException("health check failed: HTTP " + response.statusCode());
            }
            return objectMapper.readValue(response.body(), new TypeReference<Map<String, Object>>() {});
        }, "health");
    }

    // ── SSE 解析 ──

    private static final ScheduledThreadPoolExecutor DEADLINES = new ScheduledThreadPoolExecutor(1,
            Thread.ofPlatform().daemon().name("judge-stream-timeout").factory());
    static { DEADLINES.setRemoveOnCancelPolicy(true); }

    // BodyHandlers.ofInputStream completes at the headers. Bound body reads separately.
    private JudgeResult readStream(HttpResponse<java.io.InputStream> response, JudgeEventListener listener) throws IOException {
        final long start = System.nanoTime();
        final long total = TimeUnit.SECONDS.toNanos(props.getTimeoutSeconds());
        final long idle = TimeUnit.SECONDS.toNanos(props.getStreamIdleSeconds());
        AtomicLong deadline = new AtomicLong(start + TimeUnit.SECONDS.toNanos(props.getFirstFrameSeconds()));
        var guard = DEADLINES.scheduleWithFixedDelay(() -> {
            long now = System.nanoTime();
            if (now - start >= total || now - deadline.get() >= 0) {
                try { response.body().close(); } catch (IOException ignored) { }
            }
        }, 250, 250, TimeUnit.MILLISECONDS);
        try (var body = response.body()) {
            if (response.statusCode() != 200) {
                String reason = new String(body.readNBytes(1024), java.nio.charset.StandardCharsets.UTF_8);
                throw new IOException(reason.contains("testcase not found") ? "testcase not found"
                        : "oj-judger HTTP " + response.statusCode());
            }
            return consumeSse(body, listener, () -> deadline.set(System.nanoTime() + idle));
        } finally {
            guard.cancel(false);
        }
    }

    private static final java.util.Set<String> FINAL_VERDICTS = java.util.Set.of(
            "OK", "AC", "WA", "TLE", "MLE", "RE", "CE", "PE", "OLE", "SE", "PA");

    @SuppressWarnings("unchecked")
    private JudgeResult consumeSse(java.io.InputStream body, JudgeEventListener listener, Runnable progress) throws IOException {
        var reader = new BufferedReader(new InputStreamReader(body, java.nio.charset.StandardCharsets.UTF_8));
        String line;
        String currentEvent = null;
        StringBuilder currentData = new StringBuilder();

        String verdict;
        int totalTimeMs = 0;
        int maxMemoryKb = 0;
        String compileOutput = "";
        boolean compileError = false;
        String error = "";
        List<Map<String, Object>> testcases = new ArrayList<>();

        while ((line = reader.readLine()) != null) {
            if (line.startsWith("event:")) {
                currentEvent = line.substring(6).trim();
            } else if (line.startsWith("data:")) {
                if (!currentData.isEmpty()) currentData.append((char) 10);
                currentData.append(line.substring(5).stripLeading());
            } else if (line.isEmpty() && currentEvent != null) {
                // 空行 = 事件结束
                try {
                    Map<String, Object> data = objectMapper.readValue(
                            currentData.toString(), new TypeReference<Map<String, Object>>() {});

                    progress.run();
                    switch (currentEvent) {
                        case "status" -> {
                            if (listener != null) {
                                listener.onStatus((String) data.get("judgeStatus"),
                                        data.get("done") != null ? ((Number) data.get("done")).intValue() : 0,
                                        data.get("total") != null ? ((Number) data.get("total")).intValue() : 0);
                            }
                        }
                        case "testcase" -> {
                            testcases.add(data);
                            if (listener != null) {
                                listener.onTestcase(data);
                            }
                        }
                        case "final" -> {
                            verdict = (String) data.get("verdict");
                            if (verdict == null || !FINAL_VERDICTS.contains(verdict)) {
                                throw new IOException("Invalid judge final verdict");
                            }
                            totalTimeMs = data.get("totalTimeMs") != null
                                    ? ((Number) data.get("totalTimeMs")).intValue() : 0;
                            maxMemoryKb = data.get("maxMemoryKb") != null
                                    ? ((Number) data.get("maxMemoryKb")).intValue() : 0;
                            compileOutput = (String) data.getOrDefault("compileOutput", "");
                            compileError = (boolean) data.getOrDefault("compileError", false);
                            error = (String) data.getOrDefault("error", "");
                            if (data.get("testcases") instanceof List<?> tcs) {
                                testcases = (List<Map<String, Object>>) tcs;
                            }
                            if (listener != null) {
                                listener.onFinal(verdict, totalTimeMs, maxMemoryKb, compileOutput, compileError, error, testcases);
                            }
                            return new JudgeResult(verdict, totalTimeMs, maxMemoryKb, compileOutput, compileError, error, testcases);
                        }
                    }
                } catch (RuntimeException e) {
                    throw new IOException("Invalid judge event or failed listener", e);
                }
                currentEvent = null;
                currentData.setLength(0);
            }
        }

        throw new java.io.EOFException("Judge stream closed before final");
    }

    private void writePart(java.io.ByteArrayOutputStream out, String boundary,
                           String name, byte[] data, String filename) throws IOException {
        StringBuilder header = new StringBuilder();
        header.append("--").append(boundary).append("\r\n");
        header.append("Content-Disposition: form-data; name=\"").append(name).append("\"");
        if (filename != null) {
            header.append("; filename=\"").append(filename).append("\"");
        }
        header.append("\r\n");
        header.append("Content-Type: application/octet-stream\r\n\r\n");
        out.write(header.toString().getBytes());
        out.write(data);
        out.write("\r\n".getBytes());
    }

    // ── 事件回调接口 ──

    public interface JudgeEventListener {
        void onStatus(String judgeStatus, int done, int total);
        void onTestcase(Map<String, Object> testcase);
        void onFinal(String verdict, int totalTimeMs, int maxMemoryKb,
                     String compileOutput, boolean compileError, String error,
                     List<Map<String, Object>> testcases);
    }
}
