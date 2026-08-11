package com.eduoj.submission.worker;

import com.eduoj.common.event.SubmissionJudgedEvent;
import com.eduoj.common.security.ContextPolicy;
import org.springframework.context.ApplicationEventPublisher;

import com.eduoj.judge.config.JudgeProperties;
import com.eduoj.judge.service.JudgerClient;
import com.eduoj.problem.entity.ProblemEntity;
import com.eduoj.problem.mapper.ProblemMapper;
import com.eduoj.problem.mapper.TestcaseMapper;
import com.eduoj.problem.service.ProblemSolveContextResolver;
import com.eduoj.problem.service.TestcaseService;
import com.eduoj.submission.config.AmqpConfig;
import com.eduoj.submission.entity.JudgeTaskEntity;
import com.eduoj.submission.entity.SubmissionEntity;
import com.eduoj.submission.entity.TestcaseResultEntity;
import com.eduoj.submission.mapper.JudgeTaskMapper;
import com.eduoj.submission.mapper.SubmissionMapper;
import com.eduoj.submission.mapper.TestcaseResultMapper;
import com.eduoj.submission.mq.JudgeMessage;
import com.eduoj.submission.sse.SseEmitterRegistry;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.amqp.AmqpRejectAndDontRequeueException;
import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.stereotype.Component;

import java.net.InetAddress;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 判题 MQ 消费者 + 判题回调。
 *
 * <p>每个 MQ 消息触发 4 步：
 * <ol>
 *   <li>乐观锁拾取 judge_tasks 行</li>
 *   <li>从 submissions 表取提交上下文</li>
 *   <li>调 {@link JudgerClient#judge}，在每个回调中：
 *       <ul>
 *         <li>onStatus → 写 submissions.judgeStatus + 推 SSE</li>
 *         <li>onTestcase → upsert testcase_results 表 + 推 SSE</li>
 *         <li>onFinal → 汇总 receipts + 计分 + 写 submissions 根表 + 推 SSE complete</li>
 *       </ul>
 *   </li>
 * </ol>
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class JudgeWorker {

    private static final int MAX_ATTEMPTS = 3;

    private final JudgeTaskMapper judgeTaskMapper;
    private final SubmissionMapper submissionMapper;
    private final ProblemMapper problemMapper;
    private final TestcaseMapper testcaseMapper;
    private final TestcaseService testcaseService;
    private final TestcaseResultMapper testcaseResultMapper;

    private final JudgerClient judgerClient;
    private final SseEmitterRegistry registry;
    private final JudgeProperties judgeProperties;
    private final ProblemSolveContextResolver contextResolver;
    private final ApplicationEventPublisher eventPublisher;

    private String nodeId;

    @RabbitListener(queues = AmqpConfig.SUBMIT_QUEUE)
    public void onSubmit(JudgeMessage msg) {
        handle(msg);
    }

    @RabbitListener(queues = AmqpConfig.RUN_QUEUE, containerFactory = "runListenerContainerFactory")
    public void onRun(JudgeMessage msg) {
        handleRun(msg);
    }

    private void handle(JudgeMessage msg) {
        String submissionId = msg.submissionId();
        String protocol = msg.protocol();
        String runKind = msg.runKind();

        if (!JudgeMessage.PROTOCOL.equals(protocol)) {
            log.warn("unknown judge protocol: {}, submissionId={}", protocol, submissionId);
            throw new AmqpRejectAndDontRequeueException("unknown protocol: " + protocol);
        }
        if (!JudgeMessage.KIND_SUBMIT.equals(runKind)) {
            log.warn("bad runKind={} for submissionId={}", runKind, submissionId);
            throw new AmqpRejectAndDontRequeueException("bad runKind: " + runKind);
        }

        // 1. 乐观锁拾取
        JudgeTaskEntity task = judgeTaskMapper.selectById(submissionId);
        if (task == null) {
            log.warn("judge_task missing for submissionId={}, skip", submissionId);
            return;
        }
        if (task.getStartedAt() != null) {
            log.info("judge_task already picked up node={}, skip submissionId={}", task.getNodeId(), submissionId);
            return;
        }
        int attempts = task.getAttempts() == null ? 0 : task.getAttempts();
        if (attempts >= MAX_ATTEMPTS) {
            log.error("judge_task exhausted attempts, send to DLQ submissionId={}", submissionId);
            markSubmissionSystemError(submissionId, "max attempts exhausted");
            return;
        }
        OffsetDateTime startedAt = OffsetDateTime.now();
        var claim = new com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper<JudgeTaskEntity>()
                .eq(JudgeTaskEntity::getId, submissionId)
                .isNull(JudgeTaskEntity::getStartedAt)
                .set(JudgeTaskEntity::getNodeId, getNodeId())
                .set(JudgeTaskEntity::getStartedAt, startedAt)
                .set(JudgeTaskEntity::getAttempts, attempts + 1);
        if (judgeTaskMapper.update(null, claim) == 0) {
            JudgeTaskEntity latest = judgeTaskMapper.selectById(submissionId);
            log.info("judge_task already claimed node={}, skip submissionId={}",
                    latest == null ? null : latest.getNodeId(), submissionId);
            return;
        }
        task.setNodeId(getNodeId());
        task.setStartedAt(startedAt);
        task.setAttempts(attempts + 1);

        // 2. 取 submission
        SubmissionEntity submission = submissionMapper.selectById(submissionId);
        if (submission == null) {
            markTaskDead(submissionId, "submission not found");
            return;
        }
        if (!"PENDING".equals(submission.getVerdict())) {
            log.info("submission already finished verdict={}, skip submissionId={}", submission.getVerdict(), submissionId);
            judgeTaskMapper.deleteById(submissionId);
            return;
        }
        ProblemEntity problem = problemMapper.selectById(submission.getProblemId());
        if (problem == null) {
            markSubmissionSystemError(submissionId, "problem not found: " + submission.getProblemId());
            return;
        }
        String tcId = problem.getTestcaseId();
        if (tcId == null || tcId.isBlank()) {
            markSubmissionSystemError(submissionId, "problem has no testcaseId");
            return;
        }
        clearPreviousTestcaseResults(submissionId);
        testcaseService.ensureSynced(tcId);

        int timeLimitMs = problem.getTimeLimitMs() != null ? problem.getTimeLimitMs() : 1000;
        int memoryLimitMb = problem.getMemoryLimitMb() != null ? problem.getMemoryLimitMb() : 256;
        boolean stopOnFirst = resolveStopOnFirstFailure(problem);
        String checker = checkerType(problem);
        String resultVisibility = resolveResultVisibility(submission);
        boolean realtimeReport = resolveRealtimeReport(problem) && allowRealtimeCases(resultVisibility);
        String code = submission.getCode();
        log.info("judge worker start submissionId={} problem={} type={} lang={} codeLen={} reportMode={}",
                submissionId, problem.getId(), problem.getType(), submission.getLanguage(),
                code == null ? 0 : code.length(), realtimeReport ? "realtime" : "batch");
        if ("function".equals(problem.getType())) {
            int originalLen = code == null ? 0 : code.length();
            code = assembleFunctionCode(problem, submission.getLanguage(), code);
            log.info("assembleFunctionCode submissionId={} problem={} lang={} originalLen={} finalLen={} wrapped={}",
                    submissionId, problem.getId(), submission.getLanguage(),
                    originalLen, code == null ? 0 : code.length(),
                    code != null && code.length() > originalLen + 10);
        }

        // 3. 构造回调（匿名内部类）  ──── 每帧回调写库 + 推 SSE
        JudgerClient.JudgeEventListener listener = new WorkerJudgeEventListener(submissionId, problem, realtimeReport, resultVisibility);

        // 4. SPJ 透传（handleRun 已这么用 spjConfig 取 language/sourceCode）
        Map<String, Object> spjCfg = spjConfig(problem);
        String spjLang = spjCfg != null ? String.valueOf(spjCfg.getOrDefault("language", "cpp17")) : null;
        String spjSrc = spjCfg != null ? String.valueOf(spjCfg.getOrDefault("sourceCode", "")) : null;

        // 5. 调用 judger
        try {
            judgerClient.judge(
                    tcId, submissionId, code, mapLanguage(submission.getLanguage()),
                    timeLimitMs, memoryLimitMb, 65536,
                    stopOnFirst, checker, spjLang, spjSrc,
                    listener
            );
            // judger 返常 = 判题完成；listener 已 onFinal → emitter.complete
        } catch (Exception ex) {
            log.error("judge worker error submissionId={}: {}", submissionId, ex.getMessage(), ex);
            // 1. 写 SE（status fallback：worker 重启 / 前端未连 SSE 场景仍能查到终态）
            markSubmissionSe(submissionId, ex.getMessage());
            // 2. 推 SSE final（前端立刻看到错误，不再卡"排队中"）
            pushSubmitSystemError(submissionId, ex.getMessage());
            // 3. 不再 throw → AMQP ACK，不触发 Spring Retry 无限入队。
            //    参数级错误（如 checker=spj 但缺少 spjSource）重试毫无意义；
            //    瞬态网络故障由外部哨兵重发 SUBMIT 消息（待定）兜底，而非 MQ requeue。
        }
    }

    private void handleRun(JudgeMessage msg) {
        String runId = msg.submissionId();
        if (!JudgeMessage.PROTOCOL.equals(msg.protocol())) {
            log.warn("unknown run protocol: {}, runId={}", msg.protocol(), runId);
            throw new AmqpRejectAndDontRequeueException("unknown protocol: " + msg.protocol());
        }
        if (!JudgeMessage.KIND_RUN.equals(msg.runKind())) {
            log.warn("bad runKind={} for runId={}", msg.runKind(), runId);
            throw new AmqpRejectAndDontRequeueException("bad runKind: " + msg.runKind());
        }

        JudgeTaskEntity task = judgeTaskMapper.selectById(runId);
        if (task != null) {
            if (task.getStartedAt() != null) {
                log.info("run judge_task already picked up node={}, skip runId={}", task.getNodeId(), runId);
                return;
            }
            task.setNodeId(getNodeId());
            task.setStartedAt(OffsetDateTime.now());
            task.setAttempts((task.getAttempts() == null ? 0 : task.getAttempts()) + 1);
            judgeTaskMapper.updateById(task);
        }

        ProblemEntity problem = problemMapper.selectById(msg.problemId());
        if (problem == null) {
            pushRunSystemError(runId, "problem not found: " + msg.problemId());
            return;
        }
        List<SampleCase> samples = sampleCases(problem);
        if (samples.isEmpty()) {
            pushRunSystemError(runId, "problem has no visible samples");
            return;
        }
        String code = msg.code();
        if (code == null || code.isBlank()) {
            pushRunSystemError(runId, "code is empty");
            return;
        }
        if ("function".equals(problem.getType())) {
            code = assembleFunctionCode(problem, msg.language(), code);
        }

        waitForEmitter(runId);
        registry.pushStatus(runId, "queued", 0, samples.size());

        int timeLimitMs = problem.getTimeLimitMs() != null ? problem.getTimeLimitMs() : 1000;
        int memoryLimitMb = problem.getMemoryLimitMb() != null ? problem.getMemoryLimitMb() : 256;
        String checker = checkerType(problem);
        Map<String, Object> spjCfg = spjConfig(problem);
        String spjLanguage = spjCfg != null ? String.valueOf(spjCfg.getOrDefault("language", "cpp17")) : null;
        String spjSource = spjCfg != null ? String.valueOf(spjCfg.getOrDefault("sourceCode", "")) : null;
        List<JudgerClient.RunTestcase> runTestcases = samples.stream()
                .map(sample -> new JudgerClient.RunTestcase(sample.input(), sample.output()))
                .toList();

        List<Map<String, Object>> received = new ArrayList<>();
        JudgerClient.JudgeEventListener listener = new JudgerClient.JudgeEventListener() {
            @Override
            public void onStatus(String judgeStatus, int done, int total) {
                registry.pushStatus(runId, judgeStatus, done, total > 0 ? total : samples.size());
            }

            @Override
            public void onTestcase(Map<String, Object> testcase) {
                Map<String, Object> enriched = enrichRunTestcase(samples, testcase, "SE", null);
                received.add(enriched);
                registry.pushTestcase(runId, enriched);
            }

            @Override
            public void onFinal(String verdict, int totalTimeMs, int maxMemoryKb,
                                String compileOutput, boolean compileError, String error,
                                List<Map<String, Object>> testcases) {
                String finalVerdict = (verdict == null || verdict.isBlank()) ? "SE" : verdict;
                List<Map<String, Object>> finalCases = enrichRunTestcases(samples,
                        testcases == null || testcases.isEmpty() ? received : testcases,
                        finalVerdict, error);
                Map<String, Object> payload = new java.util.LinkedHashMap<>();
                payload.put("verdict", finalVerdict);
                payload.put("totalTimeMs", totalTimeMs);
                payload.put("maxMemoryKb", maxMemoryKb);
                payload.put("compileOutput", compileOutput);
                payload.put("compileError", compileError);
                payload.put("error", error);
                payload.put("testcases", finalCases);
                payload.put("finishedAt", OffsetDateTime.now().toString());
                registry.pushFinal(runId, payload);
            }
        };

        try {
            judgerClient.run(
                    runId,
                    code,
                    mapLanguage(msg.language()),
                    runTestcases,
                    checker,
                    spjLanguage,
                    spjSource,
                    timeLimitMs,
                    memoryLimitMb,
                    65536,
                    listener
            );
        } catch (Exception ex) {
            log.error("run judge worker error runId={}: {}", runId, ex.getMessage(), ex);
            pushRunSystemError(runId, ex.getMessage());
        }
    }

    private void pushRunSystemError(String runId, String message) {
        registry.pushStatus(runId, "failed", 0, 0);
        Map<String, Object> payload = new java.util.LinkedHashMap<>();
        payload.put("verdict", "SE");
        payload.put("totalTimeMs", 0);
        payload.put("maxMemoryKb", 0);
        payload.put("error", message);
        payload.put("testcases", List.of());
        payload.put("finishedAt", OffsetDateTime.now().toString());
        registry.pushFinal(runId, payload);
    }

    /**
     * 同步 SE + SSE final（提交判题异常场景）。
     * <p>
     * 与 {@link #pushRunSystemError} 类似：构造 verdict=SE 的 final payload，
     * 通过 {@link SseEmitterRegistry#pushFinal} 直接终结前端 SSE。
     */
    private void pushSubmitSystemError(String submissionId, String message) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("verdict", "SE");
        payload.put("totalTimeMs", 0);
        payload.put("maxMemoryKb", 0);
        payload.put("error", message);
        payload.put("testcases", List.of());
        payload.put("judgeNodeId", getNodeId());
        payload.put("finishedAt", OffsetDateTime.now().toString());
        registry.pushFinal(submissionId, payload);
    }

    private void waitForEmitter(String targetId) {
        long deadline = System.currentTimeMillis() + 2000;
        while (!registry.isRegistered(targetId) && System.currentTimeMillis() < deadline) {
            try {
                Thread.sleep(50);
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
                return;
            }
        }
    }

    private void markTaskDead(String submissionId, String reason) {
        try {
            JudgeTaskEntity t = judgeTaskMapper.selectById(submissionId);
            if (t != null) {
                t.setNodeId(getNodeId() + ":dead:" + reason);
                judgeTaskMapper.updateById(t);
            }
        } catch (Exception ignored) { }
    }

    private void markSubmissionSystemError(String submissionId, String message) {
        markSubmissionSe(submissionId, message);
    }

    private void markSubmissionSe(String submissionId, String message) {
        try {
            SubmissionEntity e = submissionMapper.selectById(submissionId);
            if (e == null || !"PENDING".equals(e.getVerdict())) return;
            e.setVerdict("SE");
            e.setJudgeStatus("failed");
            e.setCompileOutput(message != null && message.length() > 16384
                    ? message.substring(0, 16384) : message);
            e.setJudgedAt(OffsetDateTime.now());
            submissionMapper.updateById(e);
        } catch (Exception ex) {
            log.warn("markSubmissionSe failed submissionId={}: {}", submissionId, ex.getMessage());
        }
    }

    private void clearPreviousTestcaseResults(String submissionId) {
        try {
            var wrapper = new com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper<TestcaseResultEntity>()
                    .eq(TestcaseResultEntity::getSubmissionId, submissionId);
            int deleted = testcaseResultMapper.delete(wrapper);
            if (deleted > 0) {
                log.info("cleared previous testcase_results submissionId={} count={}", submissionId, deleted);
            }
        } catch (Exception ex) {
            log.warn("clear previous testcase_results failed submissionId={}: {}", submissionId, ex.getMessage());
        }
    }

    private String getNodeId() {
        if (nodeId != null) return nodeId;
        try {
            nodeId = InetAddress.getLocalHost().getHostName() + ":" + System.identityHashCode(this);
        } catch (Exception e) {
            nodeId = "unknown:" + System.identityHashCode(this);
        }
        return nodeId;
    }

    // ── 回调实现 ──

    /**
     * 内嵌在 worker 线程内的判题回调：每帧事件落 DB + 推 SSE。
     */
    private class WorkerJudgeEventListener implements JudgerClient.JudgeEventListener {
        private final String submissionId;
        private final ProblemEntity problem;
        private final boolean realtimeReport;
        private final String resultVisibility;
        private final List<Map<String, Object>> receivedTestcases = new ArrayList<>();

        WorkerJudgeEventListener(String submissionId, ProblemEntity problem, boolean realtimeReport, String resultVisibility) {
            this.submissionId = submissionId;
            this.problem = problem;
            this.realtimeReport = realtimeReport;
            this.resultVisibility = resultVisibility;
        }

        @Override
        public void onStatus(String judgeStatus, int done, int total) {
            try {
                SubmissionEntity e = submissionMapper.selectById(submissionId);
                if (e == null) return;
                e.setJudgeStatus(judgeStatus);
                submissionMapper.updateById(e);
            } catch (Exception ex) {
                log.warn("onStatus write failed submissionId={}: {}", submissionId, ex.getMessage());
            }
            registry.pushStatus(submissionId, judgeStatus, done, total);
        }

        @Override
        public void onTestcase(Map<String, Object> testcase) {
            Map<String, Object> enriched = enrichSubmitTestcase(problem, testcase);
            receivedTestcases.add(enriched);
            try {
                int index = ((Number) enriched.getOrDefault("tcIndex", 0)).intValue();
                String verdict = (String) enriched.getOrDefault("verdict", "SE");
                int score = ((Number) enriched.getOrDefault("score", 0)).intValue();
                int timeMs = ((Number) enriched.getOrDefault("timeMs", 0)).intValue();
                int memoryKb = ((Number) enriched.getOrDefault("memoryKb", 0)).intValue();
                testcaseResultMapper.upsert(submissionId, index, verdict, score, timeMs, memoryKb);
            } catch (Exception ex) {
                log.warn("onTestcase write failed submissionId={}: {}", submissionId, ex.getMessage());
            }
            if (realtimeReport) {
                registry.pushTestcase(submissionId, enriched);
            }
        }

        @Override
        public void onFinal(String verdict, int totalTimeMs, int maxMemoryKb,
                            String compileOutput, boolean compileError, String error,
                            List<Map<String, Object>> testcases) {
            try {
                SubmissionEntity e = submissionMapper.selectById(submissionId);
                if (e == null) return;

                List<Integer> perCaseScore = readPerCaseScore(problem.getTestcaseId());
                int configuredTotal = perCaseScore.stream().mapToInt(Integer::intValue).sum();
                List<Map<String, Object>> sourceCases = testcases != null && !testcases.isEmpty()
                        ? testcases : receivedTestcases;
                List<Map<String, Object>> enrichedCases = completeSubmitTestcases(problem, sourceCases);
                ScoreResult scoreResult = scoreSubmission(problem, verdict, enrichedCases, perCaseScore, configuredTotal);
                String finalVerdict = scoreResult.verdict();
                e.setVerdict(finalVerdict);
                e.setScore(scoreResult.score());
                e.setTimeMs(totalTimeMs);
                e.setMemoryKb(maxMemoryKb);
                if (compileOutput != null && !compileOutput.isEmpty()) {
                    e.setCompileOutput(compileOutput.length() > 16384
                            ? compileOutput.substring(0, 16384) : compileOutput);
                }
                e.setJudgeStatus("finished");
                e.setJudgedAt(OffsetDateTime.now());

                // testcase_results 回流到 submissions JSONB
                List<TestcaseResultEntity> loaded = testcaseResultMapper.selectBySubmission(submissionId);
                if (loaded != null && !loaded.isEmpty()) {
                    List<Map<String, Object>> tcsJson = new ArrayList<>();
                    for (TestcaseResultEntity l : loaded) {
                        Map<String, Object> m = new HashMap<>();
                        m.put("tcIndex", l.getTestCaseIndex());
                        m.put("verdict", l.getVerdict());
                        m.put("score", l.getScore());
                        m.put("timeMs", l.getTimeMs());
                        m.put("memoryKb", l.getMemoryKb());
                        Map<String, Object> raw = findCaseByIndex(sourceCases, l.getTestCaseIndex());
                        if (raw != null) {
                            copyIfPresent(raw, m, "input");
                            copyIfPresent(raw, m, "expected");
                            copyIfPresent(raw, m, "expectedOutput");
                            copyIfPresent(raw, m, "output");
                            copyIfPresent(raw, m, "actualOutput");
                            copyIfPresent(raw, m, "stderr");
                            copyIfPresent(raw, m, "error");
                        }
                        tcsJson.add(m);
                    }
                    e.setTestcaseResults(completeSubmitTestcases(problem, tcsJson));
                } else {
                    e.setTestcaseResults(enrichedCases);
                }
                submissionMapper.updateById(e);

                // 重判完成：把 rejudge_run_kind 恢复为 'submit'（不新增行，原地覆盖同一行），
                // 使该提交重新计入个人统计/全站排行/题目 solved 标记等统计口径。
                // 注意不能提前改 e（否则下方 recalc 判断走错分支），且恢复值用 'submit' 而非 null
                // （MyBatis-Plus updateById 默认忽略 null 字段）。
                if (!"submit".equals(e.getRejudgeRunKind())) {
                    SubmissionEntity restore = new SubmissionEntity();
                    restore.setId(e.getId());
                    restore.setRejudgeRunKind("submit");
                    submissionMapper.updateById(restore);
                }

                // 题目统计：新提交增量 +1；重判(rejudge_run_kind='rejudge')不新增提交行但verdict可能翻转，全量重算
                // 注意：rejudge_run_kind 有 DB 默认值 'submit'，新提交为 'submit'/'submit'，不能用 null 判断
                if ("admin_test".equals(e.getContestRunKind())) {
                    // 管理员验题只验证判题链路，不影响全局题库统计。
                } else if (!"submit".equals(e.getRejudgeRunKind())) {
                    recalcProblemStats(problem);
                } else {
                    updateProblemStats(problem, "AC".equals(finalVerdict));
                }

                // 通知竞赛榜单等消费者
                try {
                    eventPublisher.publishEvent(new SubmissionJudgedEvent(
                            submissionId,
                            e.getUserId(),
                            e.getProblemId(),
                            e.getContextType(),
                            e.getContextId(),
                            finalVerdict,
                            e.getScore(),
                            e.getSubmittedAt() == null ? null : e.getSubmittedAt().toString(),
                            e.getJudgedAt() == null ? null : e.getJudgedAt().toString(),
                            !"submit".equals(e.getRejudgeRunKind()),
                            e.getContestRunKind()
                    ));
                } catch (Exception pubEx) {
                    log.warn("publish SubmissionJudgedEvent failed submissionId={}: {}", submissionId, pubEx.getMessage());
                }

                // SSE final（含 verdict、所有 testcases、finishedAt timestamp）
                Map<String, Object> payload = new HashMap<>();
                payload.put("verdict", finalVerdict);
                payload.put("totalTimeMs", totalTimeMs);
                payload.put("maxMemoryKb", maxMemoryKb);
                payload.put("compileOutput", compileOutput);
                payload.put("error", error);
                payload.put("testcases", e.getTestcaseResults());
                payload.put("score", e.getScore());
                payload.put("judgeNodeId", getNodeId());
                payload.put("finishedAt", e.getJudgedAt().toString());
                registry.pushFinal(submissionId, maskFinalPayload(payload, resultVisibility));
            } catch (Exception ex) {
                log.error("onFinal failed submissionId={}: {}", submissionId, ex.getMessage(), ex);
                registry.completeWithError(submissionId, ex);
            }
        }
    }

    // ── problem helpers（复用 SubmissionService 逻辑）──

    private boolean resolveStopOnFirstFailure(ProblemEntity problem) {
        Map<String, Object> jc = problem.getJudgeConfig();
        String sof = jc != null ? (String) jc.get("stopOnFirstFailure") : null;
        if ("never".equals(sof)) return false;
        if ("always".equals(sof)) return true;
        String practiceMode = problem.getPracticeMode();
        return !("oi".equals(practiceMode) || "ioi".equals(practiceMode));
    }

    private boolean resolveRealtimeReport(ProblemEntity problem) {
        Map<String, Object> jc = problem.getJudgeConfig();
        String mode = jc != null && jc.get("reportMode") instanceof String s ? s : "inherit";
        return !"batch".equals(mode);
    }

    private String resolveResultVisibility(SubmissionEntity submission) {
        if (submission == null || submission.getProblemId() == null) return "full";
        try {
            ContextPolicy policy = contextResolver.resolveForSolve(
                    submission.getUserId(),
                    submission.getProblemId(),
                    submission.getContextType(),
                    submission.getContextId()
            ).getPolicy();
            return policy.resultVisibilityFor(submission.getSubmittedAt() == null ? null : submission.getSubmittedAt().toString());
        } catch (Exception ignored) {
            return "full";
        }
    }

    private boolean allowRealtimeCases(String resultVisibility) {
        return !"submitted".equals(resultVisibility) && !"summary".equals(resultVisibility);
    }

    private Map<String, Object> maskFinalPayload(Map<String, Object> payload, String resultVisibility) {
        if (payload == null) return Map.of();
        if ("submitted".equals(resultVisibility)) {
            Map<String, Object> masked = new LinkedHashMap<>();
            masked.put("verdict", "SUBMITTED");
            masked.put("totalTimeMs", 0);
            masked.put("maxMemoryKb", 0);
            masked.put("testcases", List.of());
            masked.put("score", 0);
            masked.put("judgeNodeId", payload.get("judgeNodeId"));
            masked.put("finishedAt", payload.get("finishedAt"));
            return masked;
        }
        if ("summary".equals(resultVisibility)) {
            Map<String, Object> masked = new LinkedHashMap<>(payload);
            masked.remove("compileOutput");
            masked.put("testcases", List.of());
            return masked;
        }
        return payload;
    }

    private static String checkerType(ProblemEntity problem) {
        Map<String, Object> jc = problem.getJudgeConfig();
        if (jc != null) {
            Object checker = jc.get("checkerType");
            if (checker instanceof String s && !s.isBlank()) return s;
            Object nested = jc.get("checker");
            if (nested instanceof Map<?, ?> m && m.get("type") instanceof String s && !s.isBlank()) {
                return s;
            }
        }
        return "standard";
    }

    private List<Integer> readPerCaseScore(String tcId) {
        List<Integer> fallback = List.of(100);
        if (tcId == null) return fallback;
        var tce = testcaseMapper.selectById(tcId);
        if (tce == null || tce.getMateJson() == null) return fallback;
        Object tcsRaw = tce.getMateJson().get("testcases");
        if (!(tcsRaw instanceof List<?> list)) return fallback;

        List<Integer> scores = new ArrayList<>();
        boolean anyScoreSet = false;
        for (Object item : list) {
            if (item instanceof Map<?, ?> m && m.get("score") instanceof Number s) {
                scores.add(s.intValue());
                anyScoreSet = true;
            } else {
                scores.add(null);
            }
        }
        if (scores.isEmpty()) return fallback;
        if (!anyScoreSet) {
            int n = scores.size();
            int base = 100 / n;
            int remainder = 100 - base * n;
            List<Integer> even = new ArrayList<>();
            for (int i = 0; i < n; i++) even.add(base + (i < remainder ? 1 : 0));
            return even;
        }
        List<Integer> result = new ArrayList<>();
        for (Integer s : scores) result.add(s != null ? s : 0);
        return result;
    }

    private Map<Integer, Boolean> readSampleByIndex(String tcId) {
        Map<Integer, Boolean> result = new HashMap<>();
        if (tcId == null) return result;
        var tce = testcaseMapper.selectById(tcId);
        if (tce == null || tce.getMateJson() == null) return result;
        Object tcsRaw = tce.getMateJson().get("testcases");
        if (tcsRaw instanceof List<?> list) {
            for (Object item : list) {
                if (item instanceof Map<?, ?> m && m.get("index") instanceof Number idx) {
                    result.put(idx.intValue(), !Boolean.TRUE.equals(m.get("hidden")));
                }
            }
        }
        return result;
    }

    private Map<String, Object> enrichSubmitTestcase(ProblemEntity problem, Map<String, Object> testcase) {
        return enrichSubmitTestcases(problem, List.of(testcase)).get(0);
    }

    private List<Map<String, Object>> enrichSubmitTestcases(ProblemEntity problem, List<Map<String, Object>> testcases) {
        List<Integer> perCaseScore = readPerCaseScore(problem.getTestcaseId());
        Map<Integer, Boolean> sampleByIndex = readSampleByIndex(problem.getTestcaseId());
        List<Map<String, Object>> result = new ArrayList<>();
        if (testcases == null) return result;
        for (Map<String, Object> testcase : testcases) {
            Map<String, Object> enriched = new java.util.LinkedHashMap<>(testcase);
            int idx = numberValue(enriched.get("tcIndex"), 0);
            if (idx >= 1 && idx <= perCaseScore.size()) {
                enriched.put("score", perCaseScore.get(idx - 1));
            } else {
                enriched.putIfAbsent("score", 0);
            }
            if (idx > 0) {
                enriched.put("isSample", sampleByIndex.getOrDefault(idx, false));
            }
            result.add(enriched);
        }
        return result;
    }

    private List<Map<String, Object>> completeSubmitTestcases(ProblemEntity problem, List<Map<String, Object>> testcases) {
        List<Integer> perCaseScore = readPerCaseScore(problem.getTestcaseId());
        Map<Integer, Boolean> sampleByIndex = readSampleByIndex(problem.getTestcaseId());
        Map<Integer, Map<String, Object>> byIndex = new java.util.TreeMap<>();

        if (testcases != null) {
            for (Map<String, Object> testcase : testcases) {
                int idx = numberValue(testcase.get("tcIndex"), 0);
                if (idx > 0) byIndex.put(idx, testcase);
            }
        }

        int total = Math.max(perCaseScore.size(), byIndex.keySet().stream().mapToInt(Integer::intValue).max().orElse(0));
        for (int idx = 1; idx <= total; idx++) {
            byIndex.computeIfAbsent(idx, key -> {
                Map<String, Object> pending = new java.util.LinkedHashMap<>();
                pending.put("tcIndex", key);
                pending.put("verdict", "SKIPPED");
                pending.put("timeMs", 0);
                pending.put("memoryKb", 0);
                return pending;
            });
        }

        List<Map<String, Object>> ordered = new ArrayList<>();
        for (Map.Entry<Integer, Map<String, Object>> entry : byIndex.entrySet()) {
            Map<String, Object> enriched = new java.util.LinkedHashMap<>(entry.getValue());
            int idx = entry.getKey();
            enriched.put("tcIndex", idx);
            if (idx >= 1 && idx <= perCaseScore.size()) {
                enriched.put("score", perCaseScore.get(idx - 1));
            } else {
                enriched.putIfAbsent("score", 0);
            }
            enriched.put("isSample", sampleByIndex.getOrDefault(idx, false));
            ordered.add(enriched);
        }
        return ordered;
    }

    private Map<String, Object> findCaseByIndex(List<Map<String, Object>> testcases, int index) {
        if (testcases == null) return null;
        for (Map<String, Object> testcase : testcases) {
            if (numberValue(testcase.get("tcIndex"), 0) == index) return testcase;
        }
        return null;
    }

    private void copyIfPresent(Map<String, Object> source, Map<String, Object> target, String key) {
        Object value = source.get(key);
        if (value != null) target.put(key, value);
    }

    private ScoreResult scoreSubmission(
            ProblemEntity problem,
            String verdict,
            List<Map<String, Object>> testcases,
            List<Integer> perCaseScore,
            int configuredTotal) {
        String rawVerdict = (verdict == null || verdict.isBlank()) ? "SE" : verdict;
        String practiceMode = problem.getPracticeMode() != null ? problem.getPracticeMode() : "acm";
        boolean isAcm = "acm".equals(practiceMode);
        boolean stopOnFirst = resolveStopOnFirstFailure(problem);

        if (isAcm || stopOnFirst) {
            return new ScoreResult(rawVerdict, "AC".equals(rawVerdict) ? configuredTotal : 0);
        }

        int score = 0;
        if (testcases != null) {
            for (Map<String, Object> tc : testcases) {
                if ("AC".equals(tc.get("verdict"))) {
                    int idx = numberValue(tc.get("tcIndex"), 0);
                    if (idx >= 1 && idx <= perCaseScore.size()) {
                        score += perCaseScore.get(idx - 1);
                    }
                }
            }
        }
        String finalVerdict = rawVerdict;
        if (score > 0 && score < configuredTotal) {
            finalVerdict = "PA";
        }
        return new ScoreResult(finalVerdict, score);
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> spjConfig(ProblemEntity problem) {
        if (!"spj".equals(checkerType(problem))) return null;
        Map<String, Object> jc = problem.getJudgeConfig();
        if (jc != null && jc.get("spj") instanceof Map<?, ?> spj) {
            return (Map<String, Object>) spj;
        }
        return null;
    }

    private List<SampleCase> sampleCases(ProblemEntity problem) {
        List<SampleCase> result = new ArrayList<>();
        if (problem.getSamples() != null) {
            int idx = 1;
            for (Map<String, Object> sample : problem.getSamples()) {
                String input = sample.get("input") == null ? "" : String.valueOf(sample.get("input"));
                String output = sample.get("output") == null ? "" : String.valueOf(sample.get("output"));
                if (!input.isBlank() || !output.isBlank()) {
                    result.add(new SampleCase(idx, input, output));
                    idx++;
                }
            }
        }
        if (!result.isEmpty()) return result;

        String input = problem.getSampleInput();
        String output = problem.getSampleOutput();
        if (input != null && output != null && !"-".equals(input.strip())) {
            result.add(new SampleCase(1, input, output));
        }
        return result;
    }

    private List<Map<String, Object>> enrichRunTestcases(
            List<SampleCase> samples,
            List<Map<String, Object>> reported,
            String finalVerdict,
            String error) {
        List<Map<String, Object>> result = new ArrayList<>();
        for (int i = 0; i < samples.size(); i++) {
            Map<String, Object> source = new java.util.LinkedHashMap<>(i < reported.size() && reported.get(i) != null
                    ? reported.get(i) : Map.of());
            source.putIfAbsent("tcIndex", samples.get(i).index());
            result.add(enrichRunTestcase(samples, source, finalVerdict, error));
        }
        return result;
    }

    private Map<String, Object> enrichRunTestcase(
            List<SampleCase> samples,
            Map<String, Object> testcase,
            String fallbackVerdict,
            String fallbackError) {
        int index = numberValue(testcase.get("tcIndex"), 0);
        if (index <= 0) index = samples.size() >= 1 ? samples.get(Math.min(samples.size() - 1, 0)).index() : 1;
        SampleCase sample = samples.get(Math.max(0, Math.min(samples.size() - 1, index - 1)));
        for (SampleCase item : samples) {
            if (item.index() == index) {
                sample = item;
                break;
            }
        }
        Map<String, Object> enriched = new java.util.LinkedHashMap<>(testcase);
        enriched.put("tcIndex", sample.index());
        enriched.putIfAbsent("verdict", fallbackVerdict);
        enriched.putIfAbsent("timeMs", 0);
        enriched.putIfAbsent("memoryKb", 0);
        enriched.put("isSample", true);
        enriched.put("input", sample.input());
        enriched.put("expected", sample.output());
        if (fallbackError != null && !fallbackError.isBlank()) {
            enriched.putIfAbsent("error", fallbackError);
        }
        return enriched;
    }

    private int numberValue(Object value, int fallback) {
        return value instanceof Number n ? n.intValue() : fallback;
    }

    /** 题目统计：提交数 +1，AC 时通过数 +1（与 SubmissionService.updateProblemStats 同步路径一致） */
    private void updateProblemStats(ProblemEntity problem, boolean ac) {
        problem.setSubmissionCount(defaultZero(problem.getSubmissionCount()) + 1);
        if (ac) problem.setAcceptedCount(defaultZero(problem.getAcceptedCount()) + 1);
        problemMapper.updateById(problem);
    }

    /**
     * 重判后全量重算题目统计（提交行数不变，但 verdict 可能翻转导致 acceptedCount 变化）。
     * 按 problemId 聚合 submissions 表，回写 submission_count / accepted_count。
     */
    private void recalcProblemStats(ProblemEntity problem) {
        var w = new com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper<SubmissionEntity>()
                .eq(SubmissionEntity::getProblemId, problem.getId())
                .and(this::excludeAdminTestSubmissions);
        Long total = submissionMapper.selectCount(w);
        Long ac = submissionMapper.selectCount(new com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper<SubmissionEntity>()
                .eq(SubmissionEntity::getProblemId, problem.getId())
                .eq(SubmissionEntity::getVerdict, "AC")
                .and(this::excludeAdminTestSubmissions));
        problem.setSubmissionCount(intVal(total));
        problem.setAcceptedCount(intVal(ac));
        problemMapper.updateById(problem);
    }

    private void excludeAdminTestSubmissions(com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper<SubmissionEntity> query) {
        query.ne(SubmissionEntity::getContextType, "contest")
                .or()
                .ne(SubmissionEntity::getContestRunKind, "admin_test")
                .or()
                .isNull(SubmissionEntity::getContestRunKind);
    }

    private static int defaultZero(Integer v) {
        return v == null ? 0 : v;
    }

    private static int intVal(Long v) {
        return v == null ? 0 : v.intValue();
    }

    private record ScoreResult(String verdict, int score) {}

    private record SampleCase(int index, String input, String output) {}

    private static String mapLanguage(String lang) {
        if (lang == null) return "cpp17";
        return switch (lang) {
            case "c" -> "c";
            case "cpp" -> "cpp17";
            case "java" -> "java17";
            case "python" -> "python3";
            default -> lang;
        };
    }

    @SuppressWarnings("unchecked")
    private static String assembleFunctionCode(ProblemEntity problem, String language, String userCode) {
        Map<String, Object> jc = problem.getJudgeConfig();
        log.info("assembleFunctionCode dbg problem={} lang={} jc={} jcKeys={}",
                problem.getId(), language, jc == null ? "null" : "map",
                jc == null ? "n/a" : jc.keySet());
        if (jc == null || !(jc.get("functionTemplates") instanceof Map<?, ?> ft)) {
            log.warn("assembleFunctionCode early-return (no templates) problem={} lang={}", problem.getId(), language);
            return userCode;
        }
        Object tmpl = ft.get(language);
        log.info("assembleFunctionCode dbg problem={} lang={} tmplType={}", problem.getId(), language, tmpl == null ? "null" : tmpl.getClass().getSimpleName());
        if (!(tmpl instanceof Map<?, ?> t)) return userCode;
        String pre = t.get("wrapperPre") instanceof String s ? s : "";
        String post = t.get("wrapperPost") instanceof String s ? s
                : (t.get("wrapper") instanceof String s2 ? s2 : "");
        StringBuilder sb = new StringBuilder();
        if (!pre.isBlank()) {
            sb.append(pre);
            if (!pre.endsWith("\n")) sb.append('\n');
        }
        sb.append(userCode);
        if (!post.isBlank()) {
            if (!post.startsWith("\n")) sb.append('\n');
            sb.append(post);
        }
        return sb.toString();
    }
}
