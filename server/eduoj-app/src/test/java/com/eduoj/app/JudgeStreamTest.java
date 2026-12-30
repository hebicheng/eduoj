package com.eduoj.app;

import com.eduoj.judge.config.JudgeProperties;
import com.eduoj.judge.service.JudgerClient;
import com.eduoj.submission.sse.SseEmitterRegistry;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;
import static org.mockito.Mockito.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class JudgeStreamTest {
    private static final String FINAL = """
            event: final
            data: {"verdict":"AC"}

            """;
    private HttpServer server;
    private JudgerClient client;
    private volatile String payload;
    private volatile boolean hold;
    private int completed;
    private boolean reject;

    @BeforeEach void start() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/api/judge", exchange -> {
            try (exchange) {
                exchange.getRequestBody().readAllBytes();
                exchange.sendResponseHeaders(200, 0);
                exchange.getResponseBody().write(payload.getBytes(StandardCharsets.UTF_8));
                exchange.getResponseBody().flush();
                if (hold) Thread.sleep(5000);
            } catch (InterruptedException ex) { Thread.currentThread().interrupt(); }
        });
        server.start();
        var properties = new JudgeProperties();
        properties.setJudgerEndpoint("http://127.0.0.1:" + server.getAddress().getPort());
        properties.setStreamIdleSeconds(1);
        properties.setFirstFrameSeconds(1);
        client = new JudgerClient(properties, new ObjectMapper());
    }

    @AfterEach void stop() { server.stop(0); }

    private JudgerClient.JudgeResult judge(String frames) throws Exception {
        payload = frames;
        return client.judge("test", "S123", "", "java", 1000, 256, 1024, false, null, null, null,
                new JudgerClient.JudgeEventListener() {
                    public void onStatus(String status, int done, int total) {}
                    public void onTestcase(Map<String,Object> testcase) {}
                    public void onFinal(String verdict, int time, int memory, String output, boolean ce,
                                        String error, List<Map<String,Object>> cases) {
                        if (reject) throw new IllegalStateException("write failed");
                        completed++;
                    }
                });
    }

    @Test void requiresCompleteFinal() {
        assertThrows(IOException.class, () -> judge(""));
        assertThrows(IOException.class, () -> judge(FINAL.stripTrailing()));
        assertThrows(IOException.class, () -> judge(FINAL.replace("AC", "PENDING")));
        assertThrows(IOException.class, () -> judge(FINAL.replace("verdict", "missing")));
        assertEquals(0, completed);
    }

    @Test void firstFinalWins() throws Exception {
        assertEquals("AC", judge(FINAL + FINAL.replace("AC", "WA")).verdict());
        assertEquals(1, completed);
    }

    @Test void failureToPersistIsNotSuccess() {
        reject = true;
        assertThrows(IOException.class, () -> judge(FINAL));
        assertEquals(0, completed);
    }

    @Test void stalledBodyTimesOut() {
        hold = true;
        assertTimeoutPreemptively(Duration.ofSeconds(3), () -> assertThrows(IOException.class, () -> judge("")));
    }

    @Test void completedRunReplaysBeforeFirstConnection() throws Exception {
        var registry = new SseEmitterRegistry(new JudgeProperties(), new ObjectMapper());
        try {
            registry.pushTestcase("R1", Map.of("tcIndex", 1));
            registry.pushFinal("R1", Map.of("verdict", "AC"));
            var completed = new java.util.concurrent.CountDownLatch(1);
            var frames = new java.util.ArrayList<String>();
            var late = new SseEmitter() {
                @Override public void send(SseEventBuilder event) {
                    frames.add(event.build().iterator().next().getData().toString());
                }
                @Override public void complete() { completed.countDown(); }
            };
            registry.register(1L, "R1", late);
            assertTrue(completed.await(2, java.util.concurrent.TimeUnit.SECONDS));
            assertEquals(2, frames.size());
            assertTrue(frames.getFirst().contains("testcase"));
            assertTrue(frames.getLast().contains("final"));
            assertEquals(0, registry.size());
        } finally { registry.close(); }
    }

    @Test void twoTabsAndLateDisconnect() throws Exception {
        var registry = new SseEmitterRegistry(new JudgeProperties(), new ObjectMapper());
        try {
            var first = mock(SseEmitter.class);
            var completed = new java.util.concurrent.CountDownLatch(1);
            var frames = new java.util.ArrayList<String>();
            var second = new SseEmitter() {
                @Override public void send(SseEventBuilder event) {
                    frames.add(event.build().iterator().next().getData().toString());
                }
                @Override public void complete() { completed.countDown(); }
            };
            registry.register(1L, "S123", first);
            registry.register(1L, "S123", second);
            assertEquals(2, registry.size());
            registry.unregister("S123", first);
            registry.unregister("S123", first);
            assertEquals(1, registry.size());
            registry.pushFinal("S123", Map.of("verdict", "AC"));
            assertTrue(completed.await(2, java.util.concurrent.TimeUnit.SECONDS));
            assertEquals(1, frames.size());
            assertTrue(frames.getFirst().contains("final"));
            assertEquals(0, registry.size());
            verify(first, never()).complete();
        } finally { registry.close(); }
    }
}
