package com.eduoj.judge.service;

import com.eduoj.judge.model.LanguageConfig;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Base64;

/**
 * 判题编排服务（02 §4.3）。
 * <p>
 * 架构：编译一次 → 二进制缓存 → 逐测试点运行（精准时间/内存）。
 * go-judge 可独立部署，编译和运行通过网络调用完成，无需共享文件系统。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class JudgeService {

    private final JudgeClient client;

    // 二进制缓存：key = submissionId，淘汰策略 SIZE+ACCESS（P0 用内存，生产改 Redis）
    // 限制最大 256 条，防止 OOM；淘汰最少近期使用的条目
    private final Map<String, String> binaryCache = java.util.Collections.synchronizedMap(
            new java.util.LinkedHashMap<>() {
                @Override
                protected boolean removeEldestEntry(Map.Entry<String, String> eldest) {
                    return size() > 256;
                }
            });

    public record CaseResult(int index, String verdict, int score,
                              long timeNs, long memoryBytes, String userOutput) {}
    public record JudgeReport(String verdict, int totalScore, int passedCases, int totalCases,
                              long maxTimeNs, long maxMemoryBytes, List<CaseResult> cases) {}

    @SuppressWarnings("unchecked")
    public JudgeReport judge(String submissionId, String sourceCode, String language,
                              int timeLimitMs, int memoryLimitKb,
                              List<Map<String, String>> testcases) {
        LanguageConfig lang = LanguageConfig.ALL.get(language);
        if (lang == null) {
            return new JudgeReport("SE", 0, 0, testcases.size(), 0, 0, List.of());
        }

        long runCpuNs = (long) timeLimitMs * lang.cpuFactor() * 1_000_000L;
        int runMemBytes = (memoryLimitKb + lang.memoryExtraMb() * 1024) * 1024;

        // ── 1. 编译（只一次）──
        String binaryB64;
        if (lang.needsCompile()) {
            JudgeClient.CompileResult cr = client.compile(sourceCode, lang);
            if (cr.error() != null) {
                String ce = cr.error().length() > 1000 ? cr.error().substring(0, 1000) : cr.error();
                return new JudgeReport("CE", 0, 0, testcases.size(), 0, 0,
                        List.of(new CaseResult(1, "CE", 0, 0, 0, ce)));
            }
            binaryB64 = cr.binaryB64();
            binaryCache.put(submissionId, binaryB64);
        } else {
            // 解释型：「二进制」就是源码的 base64
            binaryB64 = Base64.getEncoder().encodeToString(
                    sourceCode.getBytes(java.nio.charset.StandardCharsets.UTF_8));
        }

        // ── 2. 逐测试点运行 ──
        List<CaseResult> results = new ArrayList<>();
        int passed = 0;
        long maxTime = 0, maxMem = 0;
        String firstNonAc = null;

        for (int i = 0; i < testcases.size(); i++) {
            Map<String, String> tc = testcases.get(i);
            String input = tc.getOrDefault("input", "");
            String expected = tc.getOrDefault("expectedOutput", "");

            JudgeClient.CmdResult r = client.run(binaryB64, lang, input, runCpuNs, runMemBytes);

            // 系统级错误
            String sysVerdict = r.verdict();
            if (sysVerdict != null) {
                results.add(new CaseResult(i + 1, sysVerdict, 0, r.time(), r.memory(), r.stderr()));
                if (firstNonAc == null) firstNonAc = sysVerdict;
                continue;
            }

            // 运行时错误
            if (r.exitStatus() != 0) {
                results.add(new CaseResult(i + 1, "RE", 0, r.time(), r.memory(),
                        r.stderr().isBlank() ? r.stdout() : r.stderr()));
                if (firstNonAc == null) firstNonAc = "RE";
                continue;
            }

            // AC / WA
            String output = r.stdout();
            boolean ac = check(expected, output);
            int score = ac ? (100 / Math.max(1, testcases.size())) : 0;
            if (ac) passed++;
            maxTime = Math.max(maxTime, r.time());
            maxMem = Math.max(maxMem, r.memory());
            if (!ac && firstNonAc == null) firstNonAc = "WA";

            results.add(new CaseResult(i + 1, ac ? "AC" : "WA",
                    score, r.time(), r.memory(), output));
        }

        // 清理缓存
        binaryCache.remove(submissionId);

        int totalScore = results.stream().mapToInt(CaseResult::score).sum();
        String finalVerdict = firstNonAc != null ? firstNonAc : "AC";
        return new JudgeReport(finalVerdict, totalScore, passed, testcases.size(), maxTime, maxMem, results);
    }

    private boolean check(String expected, String actual) {
        String e = expected == null ? "" : expected.strip();
        String a = actual == null ? "" : actual.strip();
        e = e.replace("\r\n", "\n").replace("\r", "\n");
        a = a.replace("\r\n", "\n").replace("\r", "\n");
        return e.equals(a);
    }
}
