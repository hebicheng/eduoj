package com.eduoj.submission.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.eduoj.common.event.SubmissionJudgedEvent;
import org.springframework.context.ApplicationEventPublisher;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.common.security.ContextPolicy;
import com.eduoj.common.security.ProblemSolveContextResult;
import com.eduoj.judge.config.JudgeProperties;
import com.eduoj.judge.lang.LanguageCatalog;
import com.eduoj.judge.lang.LanguageNormalizer;
import com.eduoj.judge.service.JudgerClient;
import com.eduoj.problem.entity.ProblemEntity;
import com.eduoj.problem.mapper.ProblemMapper;
import com.eduoj.problem.service.ProblemSolveContextResolver;
import com.eduoj.problem.service.ProblemService;
import com.eduoj.user.mapper.UserStatsMapper;
import com.eduoj.problem.mapper.TestcaseMapper;
import com.eduoj.problem.service.TestcaseService;
import com.eduoj.submission.config.AmqpConfig;
import com.eduoj.submission.dto.AckView;
import com.eduoj.submission.dto.RejudgePreview;
import com.eduoj.submission.dto.RunResultView;
import com.eduoj.submission.dto.SubmissionSummaryView;
import com.eduoj.submission.dto.UserRecommendedProblemView;
import com.eduoj.submission.dto.SubmissionView;
import com.eduoj.submission.dto.UserRecentProblemView;
import com.eduoj.submission.dto.UserSubmissionActivityView;
import com.eduoj.submission.entity.JudgeTaskEntity;
import com.eduoj.submission.entity.SubmissionEntity;
import com.eduoj.submission.mapper.JudgeTaskMapper;
import com.eduoj.submission.mapper.SubmissionMapper;
import com.eduoj.submission.mq.JudgeMessage;
import com.eduoj.submission.mq.JudgeDispatcher;
import com.eduoj.user.entity.UserEntity;
import com.eduoj.user.mapper.UserMapper;
import lombok.extern.slf4j.Slf4j;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import java.util.function.Supplier;
import java.util.Objects;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * 提交服务 (02 §5)。
 * <p>
 * P0: blank 题服务端直接比对 / program 题调用 oj-judger 真实判题。
 * P1: 异步队列 + SSE 实时返回（{@link JudgeProperties#isAsync()} 控制）。
 */
@Slf4j
@Service
public class SubmissionService {

    private final SubmissionAdmission admission;
    private final TransactionTemplate transactions;
    private final SubmissionMapper submissionMapper;
    private final ProblemMapper problemMapper;
    private final UserMapper userMapper;
    private final JudgeTaskMapper judgeTaskMapper;
    private final JudgeDispatcher dispatcher;
    private final JudgerClient judgerClient;
    /** 提交前兜底同步测试数据到判题机（上传时未同步的懒加载） */
    private final TestcaseService testcaseService;
    /** 查 mate.json 取 isSample 配置 */
    private final TestcaseMapper testcaseMapper;
    /** MQ 生产者（null when RabbitMQ disabled） */
    private final RabbitTemplate rabbitTemplate;
    /** 一次性 SSE ticket 签发 */
    private final StreamTicketService streamTicketService;
    /** 队列名 / 路由 key */
    private final JudgeProperties judgeProperties;
    private final ProblemSolveContextResolver contextResolver;
    private final ApplicationEventPublisher eventPublisher;
    /** 提交记录分类标签（按 tag_ids join 名字） */
    private final com.eduoj.problem.service.TagService tagService;
    /** 提交频率限制（06 安全策略：固定窗口 + 指数退避冷却） */
    private final SubmitRateLimiter submitRateLimiter;
    /** 封榜结果隐藏统一裁决（解析失败保守隐藏，与 SSE/判题链路一致） */
    private final ResultHiddenPolicy resultHiddenPolicy;

    public SubmissionService(SubmissionAdmission admission, TransactionTemplate transactions, SubmissionMapper submissionMapper, ProblemMapper problemMapper,
                              UserMapper userMapper,
                              JudgeTaskMapper judgeTaskMapper, JudgeDispatcher dispatcher,
                              JudgerClient judgerClient, @Lazy TestcaseService testcaseService,
                              TestcaseMapper testcaseMapper,
                              RabbitTemplate rabbitTemplate,
                              StreamTicketService streamTicketService,
                              JudgeProperties judgeProperties,
                              ProblemSolveContextResolver contextResolver,
                              ApplicationEventPublisher eventPublisher,
                              com.eduoj.problem.service.TagService tagService,
                              SubmitRateLimiter submitRateLimiter,
                              ResultHiddenPolicy resultHiddenPolicy) {
        this.admission = admission;
        this.transactions = transactions;
        this.submissionMapper = submissionMapper;
        this.problemMapper = problemMapper;
        this.userMapper = userMapper;
        this.judgeTaskMapper = judgeTaskMapper;
        this.dispatcher = dispatcher;
        this.judgerClient = judgerClient;
        this.testcaseService = testcaseService;
        this.testcaseMapper = testcaseMapper;
        this.rabbitTemplate = rabbitTemplate;
        this.streamTicketService = streamTicketService;
        this.judgeProperties = judgeProperties;
        this.contextResolver = contextResolver;
        this.eventPublisher = eventPublisher;
        this.tagService = tagService;
        this.submitRateLimiter = submitRateLimiter;
        this.resultHiddenPolicy = resultHiddenPolicy;
    }

    private void publishJudged(SubmissionEntity e, boolean rejudge) {
        if (e == null || eventPublisher == null) return;
        try {
            eventPublisher.publishEvent(new SubmissionJudgedEvent(
                    e.getId(),
                    e.getUserId(),
                    e.getProblemId(),
                    e.getContextType(),
                    e.getContextId(),
                    e.getVerdict(),
                    e.getScore(),
                    e.getSubmittedAt() == null ? null : e.getSubmittedAt().toString(),
                    e.getJudgedAt() == null ? null : e.getJudgedAt().toString(),
                    rejudge,
                    e.getContestRunKind()
            ));
        } catch (Exception ex) {
            log.warn("publish SubmissionJudgedEvent failed submissionId={}: {}", e.getId(), ex.getMessage());
        }
    }

    private Map<String, Object> canonicalRequest(Map<String, Object> body) {
        var request = new java.util.HashMap<>(body);
        String type = str(body, "contextType", "public").trim().toLowerCase(java.util.Locale.ROOT);
        if (type.isEmpty()) type = "public";
        String id = str(body, "contextId", "").trim();
        if ("public".equals(type)) id = "";
        if (java.util.Set.of("homework", "exam", "course").contains(type)) {
            try {
                id = Long.toString(Long.parseLong(id));
            } catch (NumberFormatException invalid) {
                throw new ApiException(ErrorCode.VALIDATION_FAILED, "课程或任务编号无效");
            }
        }
        request.put("contextType", type);
        request.put("contextId", id.isEmpty() ? null : id);
        return request;
    }

    /**
     * 提交入口。
     * <p>
     * 当 {@link JudgeProperties#isAsync()} = true 时，除了 blank 题（仍秒答）外，
     * program/function 题走：落库 PENDING + judge_tasks 表 + 发 MQ → 返回 {@link AckView}。
     *
     * @return {@link AckView}（异步）或 {@link SubmissionView}（blank 同步）
     */
    public Object submit(Long userId, String ip, Map<String, Object> body) {
        var request = canonicalRequest(body);
        return admission.accept(userId, str(body, "requestId", null),
                id -> prepareSubmission(id, userId, ip, request), id -> replay(userId, id, request));
    }

    private Object replay(Long userId, String id, Map<String, Object> body) {
        SubmissionEntity saved = submissionMapper.selectById(id);
        if (saved == null || !Objects.equals(saved.getUserId(), userId)) throw ApiException.notFound("提交不存在");
        if (!Objects.equals(saved.getProblemId(), parseIntObj(body.get("problemId")))
                || !Objects.equals(saved.getContextType(), str(body, "contextType", "public"))
                || !Objects.equals(saved.getContextId(), str(body, "contextId", null))
                || !Objects.equals(saved.getAnswer(), str(body, "answer", null))
                || !Objects.equals(saved.getCode(), str(body, "code", null))
                || (saved.getCode() != null && !Objects.equals(saved.getLanguage(), str(body, "language", "java")))) {
            throw new ApiException(ErrorCode.CONFLICT, "请求编号已用于其他提交");
        }
        SubmissionView view = get(userId, false, id);
        return "PENDING".equals(view.verdict()) ? receipt(userId, id) : view;
    }

    private Supplier<Object> prepareSubmission(String id, Long userId, String ip, Map<String, Object> body) {
        submitRateLimiter.checkAndMark(userId);
        Integer problemId = parseIntObj(body.get("problemId"));
        String contextType = str(body, "contextType", "public");
        String contextId = str(body, "contextId", null);
        String language = str(body, "language", "java");
        String code = str(body, "code", null);
        String answer = str(body, "answer", null);

        // 1. 校验题目
        ProblemEntity problem = problemMapper.selectById(problemId);
        if (problem == null) {
            throw ApiException.notFound("题目不存在");
        }
        validateLanguage(problem, language);
        admission.lockAssignment(contextType, contextId);
        OffsetDateTime submittedAt = OffsetDateTime.now();
        ProblemSolveContextResult solveResult = contextResolver.resolveForSolve(userId, problemId, contextType, contextId);
        ContextPolicy policy = solveResult.getPolicy();
        if (!policy.isCanSubmit()) {
            throw new ApiException(ErrorCode.FORBIDDEN, policy.getRejectReason() == null ? "当前场景不允许提交" : policy.getRejectReason());
        }
        // 提交次数上限（作业/考试配置 maxSubmissions；null 不限）
        if (!"admin_test".equals(policy.getContestRunKind()) && policy.getMaxSubmissions() != null && policy.getMaxSubmissions() > 0
                && countUserContextSubmissions(userId, problemId, contextType, contextId) >= policy.getMaxSubmissions()) {
            throw new ApiException(ErrorCode.FORBIDDEN, "已达提交次数上限（" + policy.getMaxSubmissions() + " 次），无法继续提交");
        }
        OffsetDateTime deadline = policy.getHomeworkDeadline();
        boolean late = deadline != null && !submittedAt.isBefore(deadline);

        // 3. blank 题：服务端直接字符串比对（同步）
        if ("blank".equals(problem.getType())) {
            SubmissionView submitted = submitBlank(id, userId, problem, contextType, contextId, answer, ip, policy, late, submittedAt);
            return () -> maskSubmissionView(submitted, policy.isResultHiddenFor(
                    submitted.submittedAt() == null ? null : submitted.submittedAt().toString()));
        }

        // 4. program/function 题
        if (judgeProperties.isAsync()) {
            JudgeTaskEntity task = submitProgramAsync(id, userId, problem, contextType, contextId, language, code, ip, policy, late, submittedAt);
            return () -> {
                dispatcher.wake(task);
                return receipt(userId, id);
            };
        } else {
            return submitProgram(id, userId, problem, contextType, contextId, language, code, ip, policy, late, submittedAt);
        }
    }

    /** 用户在指定上下文内对某题的已提交次数（maxSubmissions 校验用） */
    private long countUserContextSubmissions(Long userId, Integer problemId, String contextType, String contextId) {
        return submissionMapper.countForQuota(userId, problemId, contextType, contextId);
    }

    /**
     * 控制台运行入口。
     * <p>
     * async 模式：synthetic runId + 发 MQ → 返回 {@link AckView}；
     * sync 模式：原逻辑直接 {@link JudgerClient#runSync} 返回 {@link RunResultView}。
     */
    public Object run(Long userId, Map<String, Object> body) {
        body = canonicalRequest(body);
        Integer problemId = parseIntObj(body.get("problemId"));
        String language = str(body, "language", "java");
        String code = str(body, "code", null);
        String contextType = str(body, "contextType", "public");
        String contextId = str(body, "contextId", null);

        if (code == null || code.isBlank()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "代码不能为空");
        }

        ProblemEntity problem = problemMapper.selectById(problemId);
        if (problem == null) {
            throw ApiException.notFound("题目不存在");
        }
        validateLanguage(problem, language);
        if ("blank".equals(problem.getType())) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "填空题不支持控制台运行");
        }
        ContextPolicy policy = contextResolver.resolveForSolve(userId, problemId, contextType, contextId).getPolicy();
        if (!policy.isCanSubmit()) {
            throw new ApiException(ErrorCode.FORBIDDEN, policy.getRejectReason() == null ? "当前场景不允许运行" : policy.getRejectReason());
        }

        String runId = admission.nextId("R");

        if (judgeProperties.isAsync()) {
            return runAsync(userId, runId, problem, language, code);
        } else {
            return runSync(userId, runId, problem, language, code);
        }
    }

    /** 异步 run 入口：签发 ticket + ACK，前端订阅 stream */
    private AckView runAsync(Long userId, String runId, ProblemEntity problem, String language, String code) {
        List<SampleCase> samples = sampleCases(problem);
        if (samples.isEmpty()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "题目未配置样例，无法运行");
        }

        streamTicketService.rememberRun(userId, runId);
        String token = streamTicketService.issue(userId, runId, "run");
        JudgeTaskEntity task = new JudgeTaskEntity();
        task.setId(runId);
        task.setSubmissionId(null);
        task.setRunKind("run");
        task.setPriority(1);
        task.setTestcaseVersion(problem.getTestcaseVersion());
        task.setAttempts(0);
        task.setEnqueuedAt(OffsetDateTime.now());
        judgeTaskMapper.insert(task);

        try {
            JudgeMessage msg = JudgeMessage.run(runId, problem.getTestcaseVersion(), OffsetDateTime.now(),
                    problem.getId(), language, code);
            rabbitTemplate.convertAndSend(AmqpConfig.EXCHANGE, AmqpConfig.RUN_ROUTING_KEY, msg);
            log.info("enqueued runId={} problem={} lang={} samples={}",
                    runId, problem.getId(), language, samples.size());
        } catch (Exception ex) {
            log.error("send run MQ failed runId={}, rolling back task", runId, ex);
            judgeTaskMapper.deleteById(runId);
            throw new ApiException(ErrorCode.INTERNAL_ERROR, "运行入队失败，请重试");
        }

        return AckView.run(runId, token, "/api/run/" + runId + "/stream");
    }

    /** 同步 run 入口：原逻辑 {@link #runSync(Long, String, ProblemEntity, String, String)} */
    private RunResultView runSync(Long userId, String runId, ProblemEntity problem, String language, String code) {
        List<SampleCase> samples = sampleCases(problem);
        if (samples.isEmpty()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "题目未配置样例，无法运行");
        }

        int timeLimitMs = problem.getTimeLimitMs() != null ? problem.getTimeLimitMs() : 1000;
        int memoryLimitMb = problem.getMemoryLimitMb() != null ? problem.getMemoryLimitMb() : 256;
        String checker = checkerType(problem);
        List<JudgerClient.RunTestcase> runTestcases = samples.stream()
                .map(sample -> new JudgerClient.RunTestcase(sample.input(), sample.output()))
                .toList();

        List<Map<String, Object>> testcaseResults = new java.util.ArrayList<>();
        String finalVerdict = "AC";
        int totalTimeMs = 0;
        int maxMemoryKb = 0;
        String compileOutput = "";
        boolean compileError = false;
        String error = "";

        String runCode = code;
        // 函数题：拼接 wrapperPre + 用户代码 + wrapperPost（仅运行时，不落库）
        if ("function".equals(problem.getType())) {
            runCode = assembleFunctionCode(problem, language, code);
        }

        try {
            // 透传 SPJ 配置（控制台运行也需要特判）
            Map<String, Object> spjCfg = spjConfig(problem);
            String spjLanguageVar = spjCfg != null ? String.valueOf(spjCfg.getOrDefault("language", "cpp17")) : null;
            String spjSourceVar = spjCfg != null ? String.valueOf(spjCfg.getOrDefault("sourceCode", "")) : null;

            JudgerClient.JudgeResult report = judgerClient.runSync(
                    runId,
                    runCode,
                    LanguageNormalizer.normalize(language),
                    runTestcases,
                    checker,
                    spjLanguageVar,
                    spjSourceVar,
                    timeLimitMs,
                    memoryLimitMb,
                    65536
            );

            finalVerdict = nonBlank(report.verdict(), "SE");
            totalTimeMs = report.totalTimeMs();
            maxMemoryKb = report.maxMemoryKb();
            compileOutput = report.compileOutput() == null ? "" : report.compileOutput();
            compileError = report.compileError();
            error = report.error() == null ? "" : report.error();

            List<Map<String, Object>> reported = report.testcases() == null ? List.of() : report.testcases();
            for (int i = 0; i < samples.size(); i++) {
                SampleCase sample = samples.get(i);
                Map<String, Object> tc = i < reported.size() && reported.get(i) != null
                        ? new java.util.LinkedHashMap<>(reported.get(i))
                        : new java.util.LinkedHashMap<>();
                tc.put("tcIndex", sample.index());
                tc.putIfAbsent("verdict", finalVerdict);
                tc.putIfAbsent("timeMs", 0);
                tc.putIfAbsent("memoryKb", 0);
                tc.put("isSample", true);
                tc.put("input", sample.input());
                tc.put("expected", sample.output());
                if (!error.isBlank()) {
                    tc.putIfAbsent("error", error);
                }
                testcaseResults.add(tc);
            }
        } catch (Exception ex) {
            log.error("run failed {} problem={}: {}", runId, problem.getId(), ex.getMessage());
            finalVerdict = "SE";
            error = ex.getMessage();
            for (SampleCase sample : samples) {
                Map<String, Object> tc = new java.util.LinkedHashMap<>();
                tc.put("tcIndex", sample.index());
                tc.put("verdict", "SE");
                tc.put("timeMs", 0);
                tc.put("memoryKb", 0);
                tc.put("isSample", true);
                tc.put("input", sample.input());
                tc.put("expected", sample.output());
                tc.put("output", "");
                tc.put("error", ex.getMessage());
                testcaseResults.add(tc);
            }
        }

        return new RunResultView(
                runId,
                String.valueOf(problem.getId()),
                language,
                finalVerdict,
                totalTimeMs,
                maxMemoryKb,
                compileOutput,
                compileError,
                error,
                testcaseResults
        );
    }

    /** 同一事务写入提交和任务。事务结束后唤醒投递器并签发一次性票据。 */
    private JudgeTaskEntity submitProgramAsync(String id, Long userId, ProblemEntity problem,
                                       String contextType, String contextId,
                                       String language, String code, String ip, ContextPolicy policy, boolean late, OffsetDateTime submittedAt) {
        if (code == null || code.isBlank()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "代码不能为空");
        }
        String tcId = problem.getTestcaseId();
        if (tcId == null || tcId.isBlank()) {
            throw new ApiException(ErrorCode.INTERNAL_ERROR, "题目未绑定测试数据，无法判题");
        }

        // 1. 落库 submissions（PENDING）
        SubmissionEntity e = new SubmissionEntity();
        e.setId(id);
        e.setUserId(userId);
        e.setProblemId(problem.getId());
        e.setContextType(contextType);
        e.setContextId(contextId);
        applyContestSubmissionKind(e, contextType, policy);
        e.setLate(late);
        e.setLanguage(language);
        e.setCode(code);
        e.setCodeLength(code.length());
        e.setVerdict("PENDING");
        e.setScore(0);
        e.setJudgeStatus("queued");
        // version_no 已废弃(V19 删除)
        e.setTestcaseVersion(problem.getTestcaseVersion());
        e.setIp(ip);
        e.setSubmittedAt(submittedAt);
        submissionMapper.insert(e);

        // 2. 入 judge_tasks 表
        JudgeTaskEntity task = new JudgeTaskEntity();
        task.setId(id);
        task.setSubmissionId(id);
        task.setRunKind("submit");
        task.setPriority(resolvePriority(contextType));
        task.setTestcaseId(tcId);
        task.setTestcaseVersion(problem.getTestcaseVersion());
        task.setAttempts(0);
        task.setEnqueuedAt(OffsetDateTime.now());
        judgeTaskMapper.insert(task);

        return task;
    }

    private AckView receipt(Long userId, String id) {
        String ticket = null;
        try {
            ticket = streamTicketService.issue(userId, id, "submit");
        } catch (Exception ex) {
            log.warn("stream ticket deferred submissionId={}", id);
        }
        return AckView.submit(id, ticket, "/api/submissions/" + id + "/stream");
    }

    /** 提交 contextType → MQ 优先级（0 考试/比赛 > 1 作业 > 2 练习 > 3 重判） */
    private int resolvePriority(String contextType) {
        if (contextType == null) return 2;
        return switch (contextType) {
            case "exam", "contest" -> 0;
            case "homework" -> 1;
            case "public", "course" -> 2;
            default -> 2;
        };
    }

    private int blankScore(ProblemEntity problem, String answer) {
        String expected = null;
        boolean caseSensitive = false;
        boolean trimWhitespace = true;
        Map<String, Object> jc = problem.getJudgeConfig();
        if (jc != null && jc.get("blankConfig") instanceof Map<?, ?> bc) {
            expected = bc.get("answer") instanceof String s ? s : null;
            caseSensitive = bc.get("caseSensitive") instanceof Boolean b ? b : false;
            trimWhitespace = bc.get("trimWhitespace") instanceof Boolean b ? b : true;
        }
        if (expected == null || expected.isBlank()) {
            throw new ApiException(ErrorCode.INTERNAL_ERROR, "题目未配置参考答案");
        }

        String userAns = Objects.requireNonNullElse(answer, "");
        String refAns = expected;
        if (trimWhitespace) {
            userAns = userAns.strip();
            refAns = refAns.strip();
        }
        boolean ac = caseSensitive ? userAns.equals(refAns) : userAns.equalsIgnoreCase(refAns);
        int maxScore = problem.getBlankScore() == null || problem.getBlankScore() <= 0 ? 100 : problem.getBlankScore();
        return ac ? maxScore : 0;
    }

    private SubmissionView submitBlank(String id, Long userId, ProblemEntity problem,
                                        String contextType, String contextId,
                                        String answer, String ip, ContextPolicy policy, boolean late, OffsetDateTime submittedAt) {
        if (answer == null || answer.isBlank()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "填空题答案不能为空");
        }

        int score = blankScore(problem, answer);
        boolean ac = score > 0;
        SubmissionEntity e = new SubmissionEntity();
        e.setId(id);
        e.setUserId(userId);
        e.setProblemId(problem.getId());
        e.setContextType(contextType);
        e.setContextId(contextId);
        applyContestSubmissionKind(e, contextType, policy);
        e.setLate(late);
        e.setAnswer(answer);
        e.setCodeLength(answer.length());
        e.setVerdict(ac ? "AC" : "WA");
        e.setScore(score);
        e.setJudgeStatus("finished");
        // version_no 已废弃(V19 删除)
        e.setTestcaseVersion(problem.getTestcaseVersion());
        e.setIp(ip);
        e.setSubmittedAt(submittedAt);
        e.setJudgedAt(OffsetDateTime.now());
        submissionMapper.insert(e);

        if (!isAdminTestSubmission(e)) updateProblemStats(problem, ac);
        afterCommit(() -> publishJudged(e, false));
        log.info("blank submit {} problem={} verdict={}", id, problem.getId(), e.getVerdict());
        return SubmissionView.from(e);
    }

    /**
     * 编程题提交——先入库，再调 oj-judger 真实判题（SSE 流式消费），更新 verdict。
     * V4 之后 tcId 直接取 problem.testcase_id（管理员在编辑页上传 ZIP 拿到的 id），
     * 不再自动上传 sample_input/sample_output 作为唯一测试点。
     */
    private Supplier<Object> submitProgram(String id, Long userId, ProblemEntity problem,
                                          String contextType, String contextId,
                                          String language, String code, String ip, ContextPolicy policy, boolean late, OffsetDateTime submittedAt) {
        if (code == null || code.isBlank()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "代码不能为空");
        }

        String tcId = problem.getTestcaseId();
        if (tcId == null || tcId.isBlank()) {
            throw new ApiException(ErrorCode.INTERNAL_ERROR, "题目未绑定测试数据，无法判题");
        }

        // 1. 入库 PENDING
        SubmissionEntity e = new SubmissionEntity();
        e.setId(id);
        e.setUserId(userId);
        e.setProblemId(problem.getId());
        e.setContextType(contextType);
        e.setContextId(contextId);
        applyContestSubmissionKind(e, contextType, policy);
        e.setLate(late);
        e.setLanguage(language);
        e.setCode(code);
        e.setCodeLength(code.length());
        e.setVerdict("PENDING");
        e.setScore(0);
        e.setJudgeStatus("queued");
        // version_no 已废弃(V19 删除)
        e.setTestcaseVersion(problem.getTestcaseVersion());
        e.setIp(ip);
        e.setSubmittedAt(submittedAt);
        submissionMapper.insert(e);

        return () -> judgeAccepted(e, problem, tcId, code, language);
    }

    private SubmissionView judgeAccepted(SubmissionEntity e, ProblemEntity problem, String tcId, String code, String language) {
        String id = e.getId();
        try {
            // 2. 确保测试数据已在判题机（上传时可能跳过；这里兜底同步）
            testcaseService.ensureSynced(tcId);

            // 2.5 函数题：拼接 wrapperPre + 用户代码 + wrapperPost（仅运行时，不落库）
            log.info("submitProgram typeCheck problem={} type={} isFunction={}",
                    problem.getId(), problem.getType(), "function".equals(problem.getType()));
            if ("function".equals(problem.getType())) {
                String originalCode = code;
                code = assembleFunctionCode(problem, language, code);
                log.info("assembleFunctionCode problem={} lang={} originalLen={} assembledLen={} wrapped={}",
                        problem.getId(), language, originalCode.length(), code.length(),
                        code.length() > originalCode.length() + 10);
            }

            // 3. 调用 oj-judger 真实判题（P0: 同步判题；生产应改为异步队列 + SSE 实时推送）
            // 计算时间/内存（OJ Backend 在调用前完成系数计算）
            int timeLimitMs = problem.getTimeLimitMs() != null ? problem.getTimeLimitMs() : 1000;
            int memoryLimitMb = problem.getMemoryLimitMb() != null ? problem.getMemoryLimitMb() : 256;

            // stopOnFirstFailure: 从 judgeConfig 读取，inherit 时跟随 practiceMode
            boolean stopOnFirst = resolveStopOnFirstFailure(problem);

            // 透传 checker + SPJ 配置给判题机
            String checker = checkerType(problem);
            Map<String, Object> spjCfg = spjConfig(problem);
            String spjLanguage = spjCfg != null ? String.valueOf(spjCfg.getOrDefault("language", "cpp17")) : null;
            String spjSource = spjCfg != null ? String.valueOf(spjCfg.getOrDefault("sourceCode", "")) : null;

            JudgerClient.JudgeResult report = judgeWithTestcaseResync(
                    tcId, id, code, language, timeLimitMs, memoryLimitMb, stopOnFirst,
                    checker, spjLanguage, spjSource);

            // 4. 更新提交结果 —— 计分（ACM/OI × 短路策略）
            String practiceMode = problem.getPracticeMode() != null ? problem.getPracticeMode() : "acm";
            boolean isAcm = "acm".equals(practiceMode);

            // 单点分值配置（从 mateJson.testcases[].score 读，缺省时等分 100）
            List<Integer> perCaseScore = readPerCaseScore(tcId);
            int configuredTotal = perCaseScore.stream().mapToInt(Integer::intValue).sum();

            int score;
            String finalVerdict = report.verdict();
            if (isAcm || stopOnFirst) {
                // ACM / OI-短路：整体二值，满分=configuredTotal
                score = "AC".equals(report.verdict()) ? configuredTotal : 0;
            } else {
                // OI-全评：逐 AC 点累加
                score = 0;
                if (report.testcases() != null) {
                    for (var tc : report.testcases()) {
                        if ("AC".equals(tc.get("verdict"))) {
                            int idx = ((Number) tc.get("tcIndex")).intValue();
                            if (idx >= 1 && idx <= perCaseScore.size()) {
                                score += perCaseScore.get(idx - 1);
                            }
                        }
                    }
                }
                // 部分通过 → verdict 覆盖为 PA（仅展示用，不污染 judger 枚举）
                if (score > 0 && score < configuredTotal) {
                    finalVerdict = "PA";
                } else if (score == 0 && !"AC".equals(report.verdict())) {
                    // 全错：保留 judger 报的首个非 AC verdict（WA/TLE/MLE/...）
                }
            }

            e.setVerdict(finalVerdict);
            e.setScore(score);
            e.setTimeMs(report.totalTimeMs());
            e.setMemoryKb(report.maxMemoryKb());

            // 从 testcase 配置里取 isSample（judger 不返回 hidden 字段）
            Map<Integer, Boolean> sampleByIndex = new HashMap<>();
            if (tcId != null) {
                var tce = testcaseMapper.selectById(tcId);
                if (tce != null && tce.getMateJson() != null) {
                    Object tcsRaw = tce.getMateJson().get("testcases");
                    if (tcsRaw instanceof List<?> list) {
                        for (Object item : list) {
                            if (item instanceof Map<?, ?> m) {
                                int idx = ((Number) m.get("index")).intValue();
                                sampleByIndex.put(idx, !Boolean.TRUE.equals(m.get("hidden")));
                            }
                        }
                    }
                }
            }

            List<Map<String, Object>> tcs = new ArrayList<>();
            if (report.testcases() != null) {
                for (var tc : report.testcases()) {
                    Map<String, Object> enriched = new java.util.LinkedHashMap<>(tc);
                    int idx = ((Number) tc.get("tcIndex")).intValue();
                    enriched.put("isSample", sampleByIndex.getOrDefault(idx, false));
                    // 回填单点分值（前端逐点展示用）
                    if (idx >= 1 && idx <= perCaseScore.size()) {
                        enriched.put("score", perCaseScore.get(idx - 1));
                    }
                    tcs.add(enriched);
                }
            }
            e.setTestcaseResults(tcs);
            e.setJudgeStatus("finished");
            if (report.compileError() || !report.compileOutput().isEmpty()) {
                e.setCompileOutput(report.compileOutput());
            }
            e.setJudgedAt(OffsetDateTime.now());
        } catch (Exception ex) {
            if (ex instanceof InterruptedException) Thread.currentThread().interrupt();
            log.error("judge failed {} problem={}", id, problem.getId(), ex);
            e.setVerdict("SE");
            e.setScore(0);
            e.setTimeMs(null);
            e.setMemoryKb(null);
            e.setTestcaseResults(null);
            e.setJudgeStatus("failed");
            e.setCompileOutput("判题服务异常");
            e.setJudgedAt(OffsetDateTime.now());
        }

        // A rejudge can supersede a synchronous request while the remote judge is running.
        SubmissionEntity settled = transactions.execute(status -> {
            if (judgeTaskMapper.lockSubmission(id) == null) throw ApiException.notFound("提交不存在");
            SubmissionEntity current = submissionMapper.selectById(id);
            if (!"PENDING".equals(current.getVerdict()) || "rejudge".equals(current.getRejudgeRunKind())) return current;
            if (submissionMapper.updateById(e) != 1) throw new IllegalStateException("Final write failed");
            if (!isAdminTestSubmission(e)) updateProblemStats(problem, "AC".equals(e.getVerdict()));
            return e;
        });
        if (settled == e) publishJudged(e, false);
        return maskSubmissionView(SubmissionView.withCode(settled), resultHiddenOf(e.getUserId(), settled));
    }

    private JudgerClient.JudgeResult judgeWithTestcaseResync(
            String tcId, String submissionId, String code, String language,
            int timeLimitMs, int memoryLimitMb, boolean stopOnFirst,
            String checker, String spjLanguage, String spjSource)
            throws java.io.IOException, InterruptedException {
        try {
            return judgerClient.judgeSync(
                    tcId, submissionId, code, LanguageNormalizer.normalize(language),
                    timeLimitMs, memoryLimitMb, 65536,
                    stopOnFirst, checker, spjLanguage, spjSource
            );
        } catch (java.io.IOException ex) {
            String message = ex.getMessage() == null ? "" : ex.getMessage();
            if (!message.contains("testcase not found")) throw ex;
            log.warn("judger testcase {} missing remotely; resync and retry submission {}", tcId, submissionId);
            testcaseService.resync(tcId);
            return judgerClient.judgeSync(
                    tcId, submissionId, code, LanguageNormalizer.normalize(language),
                    timeLimitMs, memoryLimitMb, 65536,
                    stopOnFirst, checker, spjLanguage, spjSource
            );
        }
    }

    /**
     * 判定短路策略（ACM / OI 双维）
     *  - always  → 遇错短路
     *  - never   → 评完所有点
     *  - inherit → ACM 短路 / OI 全评
     */
    private boolean resolveStopOnFirstFailure(ProblemEntity problem) {
        Map<String, Object> jc = problem.getJudgeConfig();
        String sof = jc != null ? (String) jc.get("stopOnFirstFailure") : null;
        if ("never".equals(sof)) return false;
        if ("always".equals(sof)) return true;
        // inherit
        String practiceMode = problem.getPracticeMode();
        return !("oi".equals(practiceMode) || "ioi".equals(practiceMode));
    }

    /**
     * 单点分值列表（与 mate.testcases[] 一一对应），缺省时等分 100。
     * 返回 List 的 index i 对应 tcIndex=i+1 的满分（未评测=0）。
     * 兜底：读不到 mateJson 配置时假设总分 100 的单 case 题（ACM 历史题）。
     */
    private List<Integer> readPerCaseScore(String tcId) {
        // 兜底：总分 100 视为单 case 题（用于 ACM 历史题或意外丢失 mateJson 的情况）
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
                scores.add(null); // 占位，后续等分兜底
            }
        }
        if (scores.isEmpty()) return fallback;

        // 没有任何单点分值 → 等分 100
        if (!anyScoreSet) {
            int n = scores.size();
            int base = 100 / n;
            int remainder = 100 - base * n; // 前 remainder 个点多 1 分
            List<Integer> even = new ArrayList<>();
            for (int i = 0; i < n; i++) even.add(base + (i < remainder ? 1 : 0));
            return even;
        }

        // 部分缺省：缺省的点 = 0（教师显式配置的点才计分）
        List<Integer> result = new ArrayList<>();
        for (Integer s : scores) result.add(s != null ? s : 0);
        return result;
    }

    /** 取出题目的语言白名单（judger key）。未配置返回空列表，表示全部允许。 */
    @SuppressWarnings("unchecked")
    private List<String> allowedLanguagesOf(ProblemEntity problem) {
        Map<String, Object> jc = problem.getJudgeConfig();
        if (jc != null && jc.get("allowedLanguages") instanceof List<?> l) {
            // 与提交语言同口径归一化，避免历史 java17 白名单挡住 java21 提交
            return l.stream().map(String::valueOf).map(LanguageNormalizer::normalize).toList();
        }
        return List.of();
    }

    /**
     * 校验提交/运行的语言：先看是否为系统支持语言，再看是否在题目白名单内。
     * 把判题机的 "unknown language" 400 提前到提交入口，错误信息对用户可读。
     */
    private void validateLanguage(ProblemEntity problem, String language) {
        if ("blank".equals(problem.getType())) return; // 填空题不涉及编程语言
        String key = LanguageNormalizer.normalize(language);
        if (!LanguageCatalog.contains(key)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "不支持的编程语言：" + language);
        }
        List<String> allowed = allowedLanguagesOf(problem);
        if (!allowed.isEmpty() && !allowed.contains(key)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "该题目不允许使用此语言：" + language);
        }
    }

    private List<SampleCase> sampleCases(ProblemEntity problem) {
        List<SampleCase> result = new java.util.ArrayList<>();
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

    /**
     * 返回题目的 checker 类型（standard / strict / spj）。
     * 直接透传给判题机，不再排除 spj。
     */
    private String checkerType(ProblemEntity problem) {
        Map<String, Object> jc = problem.getJudgeConfig();
        log.info("checkerType() problem={} judgeConfig={}", problem.getId(), jc);
        if (jc != null) {
            Object checker = jc.get("checkerType");
            if (checker instanceof String s && !s.isBlank()) {
                log.info("checkerType() → {} (from checkerType key)", s);
                return s;
            }
            Object nested = jc.get("checker");
            if (nested instanceof Map<?, ?> m && m.get("type") instanceof String s && !s.isBlank()) {
                log.info("checkerType() → {} (from checker.type nested)", s);
                return s;
            }
        }
        log.info("checkerType() → standard (fallback)");
        return "standard";
    }

    /**
     * 返回 SPJ 配置（language / sourceCode），如果题目不是 spj 则返回 null。
     */
    @SuppressWarnings("unchecked")
    private Map<String, Object> spjConfig(ProblemEntity problem) {
        if (!"spj".equals(checkerType(problem))) return null;
        Map<String, Object> jc = problem.getJudgeConfig();
        if (jc != null && jc.get("spj") instanceof Map<?, ?> spj) {
            return (Map<String, Object>) spj;
        }
        return null;
    }

    private String nonBlank(String value, String fallback) {
        return value != null && !value.isBlank() ? value : fallback;
    }

    private record SampleCase(int index, String input, String output) {}

    /**
     * 提交列表(分页)。
     *
     * <p>权限规则:<ul>
     *   <li>public + 无 contextId 且无 userId 过滤 → 全局公开视图,所有人可见(含匿名)</li>
     *   <li>其他上下文 → 仅本人 + 管理员可见</li>
     * </ul>
     *
     * @param userId      当前用户 ID(未登录为 null)
     * @param canManageAll 是否管理员/超管
     * @param filter      筛选条件(含 pageNo, pageSize)
     * @return Map: { items: List, total: long, pageNo, pageSize }
     */
    public java.util.Map<String, Object> list(Long userId, boolean canManageAll, Map<String, String> filter) {
        String contextType = filter.get("contextType");
        String contextId = filter.get("contextId");
        String pidRaw = filter.get("problemId");
        String userIdFilter = filter.get("userId");
        Long userIdFilterLong = parseNullableLong(userIdFilter);
        String verdict = filter.get("verdict");
        String keyword = filter.get("keyword");
        long pageNo = parseLong(filter.get("pageNo"), 1);
        long pageSize = parseLong(filter.get("pageSize"), 20);
        pageNo = Math.max(1, Math.min(pageNo, Integer.MAX_VALUE));
        pageSize = Math.max(1, Math.min(pageSize, 100));

        // 全局公开视图: public 且无 contextId 且无 userId 过滤 → 所有人可见
        boolean isPublicGlobal = "public".equals(contextType) && (contextId == null || contextId.isEmpty())
                && (userIdFilter == null || userIdFilter.isEmpty())
                && (pidRaw == null || pidRaw.isEmpty());

        var w = new com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper<SubmissionEntity>();
        // 权限过滤：
        //  - 全局公开视图（public 且无上下文/无过滤）：所有人可见
        //  - 查看自己：完整可见（含课程作业等自己提交）
        //  - 查看他人（含游客按 userId 查询）：仅公开刷题上下文（contextType=public），防泄露课程作业/私有比赛提交
        boolean viewingOthers = userIdFilterLong != null && (userId == null || !userIdFilterLong.equals(userId));
        if (!isPublicGlobal && !canManageAll && !viewingOthers) {
            if (userId == null) {
                // 匿名仅可见公开刷题上下文提交；未显式指定 contextType（或指定 homework/exam/contest 等）
                // 一律强制收窄为 public，防课程/作业/私有比赛提交的元数据（谁在哪个上下文提交了什么）外泄。
                // 显式非 public contextType 会与此条件叠加成空结果，不会回退为全量。
                // 注意：提交中心（公开提交记录，可带题目/userId 筛选）仍应可见，故此处不做"返回空"。
                w.eq(SubmissionEntity::getContextType, "public");
            } else {
                w.eq(SubmissionEntity::getUserId, userId);
            }
        }
        if (userIdFilterLong != null) {
            w.eq(SubmissionEntity::getUserId, userIdFilterLong);
            if (viewingOthers && !canManageAll) {
                w.eq(SubmissionEntity::getContextType, "public");
            }
        }
        if (contextType != null) w.eq(SubmissionEntity::getContextType, contextType);
        if (contextId != null && !contextId.isEmpty()) w.eq(SubmissionEntity::getContextId, contextId);
        if (pidRaw != null && !pidRaw.isEmpty()) {
            try { w.eq(SubmissionEntity::getProblemId, Integer.parseInt(pidRaw)); }
            catch (NumberFormatException ignored) { /* 非法值忽略 */ }
        }
        // The public submission center may narrow the normal listing to one page of active IDs.
        String ids = filter.get("ids");
        if (ids != null) {
            String[] values = ids.split(",", -1);
            if (!"public".equals(contextType) || values.length > 20
                    || java.util.Arrays.stream(values).anyMatch(id -> id.isBlank() || id.length() > 32)) {
                throw new ApiException(ErrorCode.VALIDATION_FAILED, "提交状态查询范围无效");
            }
            w.in(SubmissionEntity::getId, java.util.Arrays.asList(values));
        }
        // verdict 过滤
        if (verdict != null && !verdict.isEmpty()) w.eq(SubmissionEntity::getVerdict, verdict);
        // keyword 模糊搜索(提交 ID / 语言 / 题目题号或标题 / 提交者姓名·昵称·用户名，不含学号)
        applySubmissionKeyword(w, keyword);

        // 1. 总数(count 不需要 order by)
        long total = submissionMapper.selectCount(w);

        // 2. 分页数据(order by + limit/offset)
        // 列投影：列表视图不返回 code/answer/compile_output（build 硬编码 null），排除大字段；
        // testcase_results 为逐点结果展示所需，保留
        w.select(SubmissionEntity::getId, SubmissionEntity::getUserId, SubmissionEntity::getProblemId,
                SubmissionEntity::getContextType, SubmissionEntity::getContextId, SubmissionEntity::getLanguage,
                SubmissionEntity::getVerdict, SubmissionEntity::getScore, SubmissionEntity::getTimeMs,
                SubmissionEntity::getMemoryKb, SubmissionEntity::getTestcaseResults, SubmissionEntity::getLate,
                SubmissionEntity::getSubmittedAt, SubmissionEntity::getJudgeStatus, SubmissionEntity::getJudgedAt);
        w.orderByDesc(SubmissionEntity::getSubmittedAt);
        w.last("LIMIT " + pageSize + " OFFSET " + ((pageNo - 1) * pageSize));
        // 3. SELECT 已经在前面消费了 wrapper,这里需要复制一份用于取数据(避免 LIMIT 污染 count 环境已在前面)
        List<SubmissionEntity> entities = submissionMapper.selectList(w);
        // 4. 批量构建视图 + JOIN 题目 title / difficulty(单次 IN 查替代 N+1 或前端全量 problems)
        List<SubmissionView> items = SubmissionView.fromBatch(entities, problemMapper).stream()
                .map(item -> maskSubmissionView(item, resultHiddenOf(userId, item)))
                .toList();
        // 5. 批量 JOIN 用户表填充提交者显示名/头像（提交中心与课程作业提交列表共用此入口）
        items = fillSubmitters(items);

        // 3. 构造分页结果
        return java.util.Map.of(
                "items", items,
                "total", total,
                "pageNo", pageNo,
                "pageSize", pageSize
        );
    }

    /**
     * 提交列表统一关键字过滤：提交 ID / 语言 / 提交者(realName·handle·username，不含学号) /
     * 题目(题号带不带 P 均可 + 标题)。供提交中心(list)与比赛/活动提交列表(listContestReadable/listActivityReadable)共用，
     * 一处修改全站生效。
     */
    private void applySubmissionKeyword(LambdaQueryWrapper<SubmissionEntity> query, String keyword) {
        if (keyword == null || keyword.isBlank()) return;
        String trimmed = keyword.trim();
        String kwLower = trimmed.toLowerCase(Locale.ROOT);
        String match = "%" + kwLower + "%";
        // 题号：支持 "P123" / "123"
        String problemNo = trimmed.toUpperCase(Locale.ROOT).startsWith("P") ? trimmed.substring(1) : trimmed;
        LinkedHashSet<Integer> problemIds = new LinkedHashSet<>();
        try {
            problemIds.add(Integer.parseInt(problemNo));
        } catch (NumberFormatException ignored) {
            // 非数字：仅按题目名匹配
        }
        problemMapper.selectList(Wrappers.lambdaQuery(ProblemEntity.class)
                        .apply("LOWER(title) LIKE {0}", match)
                        .select(ProblemEntity::getId))
                .forEach(p -> {
                    if (p.getId() != null) problemIds.add(p.getId());
                });
        // 提交者：姓名/昵称/用户名（不含学号）
        List<Long> userIds = userMapper.selectList(Wrappers.lambdaQuery(UserEntity.class)
                        .and(w -> w.apply("LOWER(real_name) LIKE {0}", match)
                                .or().apply("LOWER(handle) LIKE {0}", match)
                                .or().apply("LOWER(username) LIKE {0}", match))
                        .select(UserEntity::getId))
                .stream().map(UserEntity::getId).filter(Objects::nonNull).toList();
        // 语言：对「库内实际存在的语言全集」做子串匹配后转成精确 IN 查询，
        // 与旧实现的存储值子串语义完全一致（含目录化之前的 legacy 值如 java17），
        // 同时让整个 OR 链可走索引。全集走 language 索引的 index-only 扫描，带 5 分钟缓存。
        List<String> langs = languageUniverse().stream()
                .filter(k -> k.toLowerCase(Locale.ROOT).contains(kwLower))
                .toList();
        query.and(w -> {
            // 提交 ID：系统生成、粘贴精确值为主要场景，用前缀匹配（LOWER(id) LIKE 'kw%' 可走表达式索引）；
            // 中心模糊匹配（%kw%）会强制整条 OR 链全表扫描。
            // LIKE 通配符（\ % _）按字面量转义，避免用户输入被当通配符
            w.apply("LOWER(id) LIKE {0}", likeEscape(kwLower) + "%")
                    .or().in(SubmissionEntity::getLanguage, langs.isEmpty() ? List.of("-") : langs)
                    .or().in(SubmissionEntity::getProblemId, problemIds.isEmpty() ? List.of(-1) : problemIds)
                    .or().in(SubmissionEntity::getUserId, userIds.isEmpty() ? List.of(-1L) : userIds);
        });
    }

    public java.util.Map<String, Object> listContestReadable(Long userId, String contestId, int pageNo, int pageSize,
                                                              String verdict, Integer problemId, String keyword, String contestRunKind,
                                                              OffsetDateTime submittedBefore, Long onlyMine) {
        int safePageNo = Math.max(1, pageNo);
        int safePageSize = Math.max(1, Math.min(100, pageSize));
        LambdaQueryWrapper<SubmissionEntity> query = new LambdaQueryWrapper<SubmissionEntity>()
                .eq(SubmissionEntity::getContextType, "contest")
                .eq(SubmissionEntity::getContextId, contestId)
                .eq(SubmissionEntity::getContestRunKind, contestRunKind);
        if ("official".equals(contestRunKind)) query.eq(SubmissionEntity::getContestScoreEligible, true);
        if (submittedBefore != null) {
            // 封榜防抄榜语义：隐藏"他人的封榜后提交"；本人提交始终可见（封榜后结果按 policy 脱敏）
            if (userId != null) {
                query.and(w -> w.lt(SubmissionEntity::getSubmittedAt, submittedBefore)
                        .or().eq(SubmissionEntity::getUserId, userId));
            } else {
                query.lt(SubmissionEntity::getSubmittedAt, submittedBefore);
            }
        }
        if (onlyMine != null) query.eq(SubmissionEntity::getUserId, onlyMine);
        if (verdict != null && !verdict.isBlank()) query.eq(SubmissionEntity::getVerdict, verdict);
        if (problemId != null) query.eq(SubmissionEntity::getProblemId, problemId);
        applySubmissionKeyword(query, keyword);
        long total = submissionMapper.selectCount(query);
        // 列投影：排除 code/answer/compile_output 大字段（列表视图不返回），保留逐点结果
        query.select(SubmissionEntity::getId, SubmissionEntity::getUserId, SubmissionEntity::getProblemId,
                SubmissionEntity::getContextType, SubmissionEntity::getContextId, SubmissionEntity::getContestRunKind,
                SubmissionEntity::getContestScoreEligible, SubmissionEntity::getLate, SubmissionEntity::getLanguage,
                SubmissionEntity::getVerdict, SubmissionEntity::getScore, SubmissionEntity::getTimeMs,
                SubmissionEntity::getMemoryKb, SubmissionEntity::getTestcaseResults,
                SubmissionEntity::getSubmittedAt, SubmissionEntity::getJudgeStatus, SubmissionEntity::getJudgedAt);
        query.orderByDesc(SubmissionEntity::getSubmittedAt)
                .last("LIMIT " + safePageSize + " OFFSET " + ((safePageNo - 1L) * safePageSize));
        List<SubmissionEntity> entities = submissionMapper.selectList(query);
        List<SubmissionView> items = SubmissionView.fromBatch(entities, problemMapper).stream()
                .map(item -> redactContestListing(maskSubmissionView(item, resultHiddenOf(userId, item))))
                .toList();
        return java.util.Map.of("items", items, "total", total, "pageNo", safePageNo, "pageSize", safePageSize);
    }

    /**
     * 活动提交记录（docs/20 修复）：课程作业/考试提交以 contextType=homework/exam + contextId=assignmentId 落库，
     * 与活动（contest+activityId）不在同一 contextId——按 contextIds 集合归集查询（比赛/作业/考试都计入）。
     */
    public java.util.Map<String, Object> listActivityReadable(Long userId, List<String> contextIds, int pageNo, int pageSize,
                                                              String verdict, Integer problemId, String keyword, String contestRunKind,
                                                              OffsetDateTime submittedBefore, Long onlyMine) {
        int safePageNo = Math.max(1, pageNo);
        int safePageSize = Math.max(1, Math.min(100, pageSize));
        LambdaQueryWrapper<SubmissionEntity> query = new LambdaQueryWrapper<SubmissionEntity>()
                .and(q -> SubmissionMapper.matchActivity(q, contextIds))
                .eq(SubmissionEntity::getContestRunKind, contestRunKind);
        if ("official".equals(contestRunKind)) query.eq(SubmissionEntity::getContestScoreEligible, true);
        if (submittedBefore != null) {
            // 封榜防抄榜语义：隐藏"他人的封榜后提交"；本人提交始终可见（封榜后结果按 policy 脱敏）
            if (userId != null) {
                query.and(w -> w.lt(SubmissionEntity::getSubmittedAt, submittedBefore)
                        .or().eq(SubmissionEntity::getUserId, userId));
            } else {
                query.lt(SubmissionEntity::getSubmittedAt, submittedBefore);
            }
        }
        if (onlyMine != null) query.eq(SubmissionEntity::getUserId, onlyMine);
        if (verdict != null && !verdict.isBlank()) query.eq(SubmissionEntity::getVerdict, verdict);
        if (problemId != null) query.eq(SubmissionEntity::getProblemId, problemId);
        applySubmissionKeyword(query, keyword);
        long total = submissionMapper.selectCount(query);
        // 列投影：排除 code/answer/compile_output 大字段（列表视图不返回），保留逐点结果
        query.select(SubmissionEntity::getId, SubmissionEntity::getUserId, SubmissionEntity::getProblemId,
                SubmissionEntity::getContextType, SubmissionEntity::getContextId, SubmissionEntity::getContestRunKind,
                SubmissionEntity::getContestScoreEligible, SubmissionEntity::getLate, SubmissionEntity::getLanguage,
                SubmissionEntity::getVerdict, SubmissionEntity::getScore, SubmissionEntity::getTimeMs,
                SubmissionEntity::getMemoryKb, SubmissionEntity::getTestcaseResults,
                SubmissionEntity::getSubmittedAt, SubmissionEntity::getJudgeStatus, SubmissionEntity::getJudgedAt);
        query.orderByDesc(SubmissionEntity::getSubmittedAt)
                .last("LIMIT " + safePageSize + " OFFSET " + ((safePageNo - 1L) * safePageSize));
        List<SubmissionEntity> entities = submissionMapper.selectList(query);
        List<SubmissionView> items = SubmissionView.fromBatch(entities, problemMapper).stream()
                .map(item -> redactContestListing(maskSubmissionView(item, resultHiddenOf(userId, item))))
                .toList();
        return java.util.Map.of("items", items, "total", total, "pageNo", safePageNo, "pageSize", safePageSize);
    }

    /** 语言全集缓存（语言值近乎静态）；失效期 5 分钟，查询失败回退语言目录 */
    private volatile java.util.Set<String> cachedLanguageUniverse = java.util.Set.of();
    private volatile long languageUniverseAt = 0L;

    private java.util.Set<String> languageUniverse() {
        long now = System.currentTimeMillis();
        java.util.Set<String> cached = cachedLanguageUniverse;
        if (!cached.isEmpty() && now - languageUniverseAt < 5 * 60_000L) {
            return cached;
        }
        try {
            List<String> langs = submissionMapper.selectObjs(
                            com.baomidou.mybatisplus.core.toolkit.Wrappers.<SubmissionEntity>query()
                                    .select("DISTINCT language"))
                    .stream()
                    .filter(Objects::nonNull)
                    .map(String::valueOf)
                    .filter(s -> !s.isBlank())
                    .toList();
            if (!langs.isEmpty()) {
                cachedLanguageUniverse = java.util.Set.copyOf(langs);
                languageUniverseAt = now;
                return cachedLanguageUniverse;
            }
        } catch (Exception ignored) {
            // 查询失败沿用缓存/目录
        }
        if (cached.isEmpty()) {
            return java.util.Set.copyOf(LanguageCatalog.keys());
        }
        return cached;
    }

    /** LIKE 模式转义：反斜杠、百分号、下划线按字面量匹配 */
    private static String likeEscape(String s) {
        return s.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
    }

    public SubmissionSummaryView summary(Long userId, boolean canManageAll, Map<String, String> filter) {
        String scope = filter.getOrDefault("scope", "public");
        String userIdFilter = filter.get("userId");
        Long userIdFilterLong = parseNullableLong(userIdFilter);
        if (userIdFilter != null && !userIdFilter.isBlank() && userIdFilterLong == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "用户编号无效");
        }
        String contextType = switch (scope) {
            case "contest", "homework", "exam", "practice", "public" -> scope;
            case "all" -> null;
            default -> throw new ApiException(ErrorCode.VALIDATION_FAILED, "未知的统计范围");
        };
        Long summaryUserId = userIdFilterLong;
        if (!canManageAll && !"public".equals(scope)) {
            boolean other = userIdFilterLong != null && !userIdFilterLong.equals(userId);
            if (other || userId == null) {
                // 与列表相同：查看他人仅允许公开提交，显式指定非公开上下文时交集为空。
                if (!"all".equals(scope)) return SubmissionSummaryView.builder()
                        .total(0).accepted(0).acceptanceRate(0.0).today(0).build();
                contextType = "public";
            } else {
                summaryUserId = userId;
            }
        }
        ZoneOffset zone = ZoneOffset.ofHours(8);
        OffsetDateTime todayStart = LocalDate.now(zone).atStartOfDay().atOffset(zone);
        // 数据库侧聚合：避免把整表（含 code/testcase_results 大字段）拉进内存计数
        Map<String, Object> agg = submissionMapper.selectSummaryCount(contextType, summaryUserId, todayStart);
        long total = ((Number) agg.getOrDefault("total", 0L)).longValue();
        long accepted = ((Number) agg.getOrDefault("accepted", 0L)).longValue();
        long today = ((Number) agg.getOrDefault("today", 0L)).longValue();
        double acceptanceRate = total == 0 ? 0 : Math.round((accepted * 1000.0) / total) / 10.0;
        return SubmissionSummaryView.builder()
                .total((int) total)
                .accepted((int) accepted)
                .acceptanceRate(acceptanceRate)
                .today((int) today)
                .build();
    }

    public List<UserRecentProblemView> recentProblems(Long userId, int limit) {
        int safeLimit = Math.max(1, Math.min(limit, 20));
        var w = new LambdaQueryWrapper<SubmissionEntity>()
                .select(SubmissionEntity::getProblemId, SubmissionEntity::getVerdict, SubmissionEntity::getSubmittedAt)
                .eq(SubmissionEntity::getUserId, userId)
                .apply("contest_run_kind IS DISTINCT FROM 'admin_test'")
                .eq(SubmissionEntity::getContextType, "public")
                .and(x -> x.eq(SubmissionEntity::getRejudgeRunKind, "submit").or().isNull(SubmissionEntity::getRejudgeRunKind))
                .orderByDesc(SubmissionEntity::getSubmittedAt)
                .last("LIMIT " + safeLimit);
        List<SubmissionEntity> rows = submissionMapper.selectList(w);
        if (rows.isEmpty()) return List.of();
        Map<Integer, ProblemEntity> problemMap = problemMapper.selectList(new LambdaQueryWrapper<ProblemEntity>()
                        .select(ProblemEntity::getId, ProblemEntity::getTitle, ProblemEntity::getDifficulty)
                        .in(ProblemEntity::getId, rows.stream().map(SubmissionEntity::getProblemId).distinct().toList()))
                .stream()
                .collect(java.util.stream.Collectors.toMap(ProblemEntity::getId, item -> item));
        return rows.stream()
                .map(row -> {
                    ProblemEntity problem = problemMap.get(row.getProblemId());
                    return new UserRecentProblemView(
                            row.getProblemId() == null ? null : "P" + row.getProblemId(),
                            problem == null ? "P" + row.getProblemId() : problem.getTitle(),
                            problem == null ? "mid" : problem.getDifficulty(),
                            row.getVerdict(),
                            row.getSubmittedAt()
                    );
                })
                .toList();
    }

    private static LambdaQueryWrapper<ProblemEntity> publicRecommendationQuery() {
        var query = new LambdaQueryWrapper<ProblemEntity>()
                .eq(ProblemEntity::getKind, "asset")
                .eq(ProblemEntity::getStatus, "published");
        ProblemService.applyPublicAssetClause(query);
        return query;
    }

    public List<UserRecommendedProblemView> recommendedProblems(Long userId, int limit) {
        int safeLimit = Math.max(1, Math.min(limit, 12));

        // 1. 全场景已解决：仅依据已可见的正式 AC 排除题目
        // groupBy 在 DB 侧去重，避免把用户全部 AC 提交逐行拉回
        List<Integer> solvedProblemIds = submissionMapper.selectList(new LambdaQueryWrapper<SubmissionEntity>()
                        .select(SubmissionEntity::getProblemId)
                        .eq(SubmissionEntity::getUserId, userId)
                        .apply("contest_run_kind IS DISTINCT FROM 'admin_test'")
                        .apply(UserStatsMapper.RESULT_VISIBLE)
                        .eq(SubmissionEntity::getJudgeStatus, "finished")
                        .eq(SubmissionEntity::getVerdict, "AC")
                        .and(x -> x.eq(SubmissionEntity::getRejudgeRunKind, "submit").or().isNull(SubmissionEntity::getRejudgeRunKind))
                        .groupBy(SubmissionEntity::getProblemId))
                .stream()
                .map(SubmissionEntity::getProblemId)
                .filter(java.util.Objects::nonNull)
                .toList();

        LinkedHashSet<Integer> candidateIds = new LinkedHashSet<>();

        // 2. 最近尝试（全场景信号，只留题库题）：最近 200 条正式提交中未 AC 的题，
        //    先筛出题库题（public + published），再按尝试时间先后进候选
        List<SubmissionEntity> recentAttempts = submissionMapper.selectList(new LambdaQueryWrapper<SubmissionEntity>()
                .select(SubmissionEntity::getProblemId)
                .eq(SubmissionEntity::getUserId, userId)
                .apply("contest_run_kind IS DISTINCT FROM 'admin_test'")
                .and(x -> x.eq(SubmissionEntity::getRejudgeRunKind, "submit").or().isNull(SubmissionEntity::getRejudgeRunKind))
                .orderByDesc(SubmissionEntity::getSubmittedAt)
                .last("LIMIT 200"));
        List<Integer> attemptedIds = new ArrayList<>();
        for (SubmissionEntity row : recentAttempts) {
            Integer problemId = row.getProblemId();
            if (problemId != null && !solvedProblemIds.contains(problemId) && !attemptedIds.contains(problemId)) {
                attemptedIds.add(problemId);
            }
        }
        if (!attemptedIds.isEmpty()) {
            Map<Integer, ProblemEntity> attemptedProblems = problemMapper.selectList(publicRecommendationQuery()
                            .in(ProblemEntity::getId, attemptedIds))
                    .stream()
                    .collect(java.util.stream.Collectors.toMap(ProblemEntity::getId, p -> p, (a, b) -> a));
            for (Integer problemId : attemptedIds) {
                if (attemptedProblems.containsKey(problemId)) {
                    candidateIds.add(problemId);
                    if (candidateIds.size() >= safeLimit) break;
                }
            }
        }

        // 3. 难度画像：最近 50 条 AC 提交对应题目的难度，取最高频难度作为偏好
        String preferredDifficulty = "mid";
        List<SubmissionEntity> recentAc = submissionMapper.selectList(new LambdaQueryWrapper<SubmissionEntity>()
                .select(SubmissionEntity::getProblemId)
                .eq(SubmissionEntity::getUserId, userId)
                .apply("contest_run_kind IS DISTINCT FROM 'admin_test'")
                .apply(UserStatsMapper.RESULT_VISIBLE)
                .eq(SubmissionEntity::getJudgeStatus, "finished")
                .eq(SubmissionEntity::getVerdict, "AC")
                .and(x -> x.eq(SubmissionEntity::getRejudgeRunKind, "submit").or().isNull(SubmissionEntity::getRejudgeRunKind))
                .orderByDesc(SubmissionEntity::getSubmittedAt)
                .last("LIMIT 50"));
        if (!recentAc.isEmpty()) {
            List<Integer> acProblemIds = recentAc.stream()
                    .map(SubmissionEntity::getProblemId)
                    .filter(java.util.Objects::nonNull)
                    .distinct()
                    .toList();
            List<ProblemEntity> acProblems = problemMapper.selectList(new LambdaQueryWrapper<ProblemEntity>()
                    .in(ProblemEntity::getId, acProblemIds));
            Map<String, Integer> diffCount = new HashMap<>();
            for (ProblemEntity p : acProblems) {
                diffCount.merge(nonBlank(p.getDifficulty(), "mid"), 1, Integer::sum);
            }
            preferredDifficulty = diffCount.entrySet().stream()
                    .max(Map.Entry.comparingByValue())
                    .map(Map.Entry::getKey)
                    .orElse("mid");
        }

        // 4. 热度候选（题库题）：优先同难度，再补其他难度
        if (candidateIds.size() < safeLimit) {
            LambdaQueryWrapper<ProblemEntity> popularWrapper = publicRecommendationQuery()
                    .orderByDesc(ProblemEntity::getSubmissionCount)
                    .orderByAsc(ProblemEntity::getId)
                    .last("LIMIT " + Math.max(safeLimit * 6, 36));
            if (!solvedProblemIds.isEmpty()) {
                popularWrapper.notIn(ProblemEntity::getId, solvedProblemIds);
            }
            List<ProblemEntity> popularProblems = problemMapper.selectList(popularWrapper);
            for (ProblemEntity problem : popularProblems) {
                if (problem.getId() == null || candidateIds.contains(problem.getId())) continue;
                if (preferredDifficulty.equals(nonBlank(problem.getDifficulty(), "mid"))) {
                    candidateIds.add(problem.getId());
                    if (candidateIds.size() >= safeLimit) break;
                }
            }
            if (candidateIds.size() < safeLimit) {
                for (ProblemEntity problem : popularProblems) {
                    if (problem.getId() == null || candidateIds.contains(problem.getId())) continue;
                    candidateIds.add(problem.getId());
                    if (candidateIds.size() >= safeLimit) break;
                }
            }
        }

        // 5. 随机兜底：候选仍不足时，从未做过的题库题中随机补足，保证不返回空
        if (candidateIds.size() < safeLimit) {
            LambdaQueryWrapper<ProblemEntity> fallbackWrapper = publicRecommendationQuery();
            if (!solvedProblemIds.isEmpty()) {
                fallbackWrapper.notIn(ProblemEntity::getId, solvedProblemIds);
            }
            if (!candidateIds.isEmpty()) {
                fallbackWrapper.notIn(ProblemEntity::getId, candidateIds);
            }
            List<ProblemEntity> fallbackProblems = problemMapper.selectList(fallbackWrapper
                    .last("ORDER BY random() LIMIT " + (safeLimit - candidateIds.size())));
            for (ProblemEntity problem : fallbackProblems) {
                if (problem.getId() != null) candidateIds.add(problem.getId());
            }
        }

        if (candidateIds.isEmpty()) return List.of();

        Map<Integer, ProblemEntity> problemMap = problemMapper.selectList(publicRecommendationQuery()
                        .in(ProblemEntity::getId, candidateIds))
                .stream()
                .collect(java.util.stream.Collectors.toMap(ProblemEntity::getId, item -> item));
        return candidateIds.stream()
                .map(problemMap::get)
                .filter(java.util.Objects::nonNull)
                .limit(safeLimit)
                .map(problem -> new UserRecommendedProblemView(
                        "P" + problem.getId(),
                        problem.getTitle(),
                        nonBlank(problem.getDifficulty(), "mid"),
                        firstTag(problem),
                        acceptance(problem)
                ))
                .toList();
    }

    public List<UserSubmissionActivityView> submissionActivity(Long userId, int days) {
        int safeDays = Math.max(1, Math.min(days, 30));
        LocalDate today = LocalDate.now(ZoneOffset.ofHours(8));
        OffsetDateTime from = today.minusDays(safeDays - 1L).atStartOfDay().atOffset(ZoneOffset.ofHours(8));
        // SQL 侧按天聚合（UTC+8 日界），避免把窗口内全部提交整行（含 code/testcase_results）拉回内存
        Map<LocalDate, Integer> counts = new HashMap<>();
        for (Map<String, Object> row : submissionMapper.selectActivityDayCounts(userId, from)) {
            Object day = row.get("day");
            Object cnt = row.get("cnt");
            if (day == null || cnt == null) continue;
            LocalDate d = day instanceof java.sql.Date dd ? dd.toLocalDate()
                    : day instanceof LocalDate ld ? ld
                    : LocalDate.parse(String.valueOf(day));
            counts.put(d, ((Number) cnt).intValue());
        }
        int peak = counts.values().stream().mapToInt(Integer::intValue).max().orElse(0);
        List<UserSubmissionActivityView> result = new ArrayList<>(safeDays);
        for (int i = safeDays - 1; i >= 0; i--) {
            LocalDate day = today.minusDays(i);
            int count = counts.getOrDefault(day, 0);
            int percent = peak == 0 ? 0 : Math.max(8, (int) Math.round(count * 100.0 / peak));
            if (count == 0) percent = 0;
            result.add(new UserSubmissionActivityView(dayLabel(day, today), day.toString(), count, percent));
        }
        return result;
    }

    private long parseLong(String s, long def) {
        if (s == null || s.isEmpty()) return def;
        try { return Long.parseLong(s); } catch (NumberFormatException e) { return def; }
    }

    private Long parseNullableLong(String s) {
        if (s == null || s.isEmpty()) return null;
        try { return Long.parseLong(s); } catch (NumberFormatException e) { return null; }
    }

    /** 解析 ISO 时间字符串（后端生成，解析失败返回 null 视为未逾期） */
    private OffsetDateTime parseIso(String value) {
        if (value == null || value.isBlank()) return null;
        try {
            return OffsetDateTime.parse(value);
        } catch (Exception e) {
            return null;
        }
    }

    private double acceptance(ProblemEntity problem) {
        int sub = problem.getSubmissionCount() == null ? 0 : problem.getSubmissionCount();
        int ac = problem.getAcceptedCount() == null ? 0 : problem.getAcceptedCount();
        return sub == 0 ? 0 : Math.round(ac * 1000.0 / sub) / 10.0;
    }

    private String firstTag(ProblemEntity problem) {
        List<String> names = tagService.namesByIds(problem.getTagIds());
        String first = names.isEmpty() ? null : names.get(0);
        return first == null || first.isBlank() ? "练习" : first;
    }

    private String dayLabel(LocalDate day, LocalDate today) {
        if (day.equals(today)) return "今天";
        return switch (day.getDayOfWeek()) {
            case MONDAY -> "周一";
            case TUESDAY -> "周二";
            case WEDNESDAY -> "周三";
            case THURSDAY -> "周四";
            case FRIDAY -> "周五";
            case SATURDAY -> "周六";
            case SUNDAY -> "周日";
        };
    }

    public SubmissionView get(Long userId, boolean canManageAll, String id) {
        SubmissionEntity e = submissionMapper.selectById(id);
        if (e == null) throw ApiException.notFound("提交不存在");
        ensureReadable(userId, canManageAll, e);
        return maskSubmissionView(SubmissionView.from(e), resultHiddenOf(userId, e));
    }

    public String getCode(Long userId, boolean canManageAll, String id) {
        SubmissionEntity e = submissionMapper.selectById(id);
        if (e == null) throw ApiException.notFound("提交不存在");
        ensureReadable(userId, canManageAll, e);
        return e.getCode() != null ? e.getCode() : e.getAnswer();
    }

    private void ensureReadable(Long userId, boolean canManageAll, SubmissionEntity e) {
        if (canManageAll) return;
        if (userId == null) throw ApiException.forbidden("无权访问该提交");
        if (e.getUserId() != null && e.getUserId().equals(userId)) return;
        if (e.getProblemId() != null && canManageContext(userId, e)) return;
        // 赛后互看代码：比赛结束 + showOthersCodeAfterEnd 开关开启 + 正式参赛者（policy 按查看者解析）
        if (e.getProblemId() != null && canViewCodeOthers(userId, e)) return;
        throw ApiException.forbidden("无权访问该提交");
    }

    private boolean canViewCodeOthers(Long userId, SubmissionEntity e) {
        try {
            return contextResolver.resolveForSolve(userId, e.getProblemId(), e.getContextType(), e.getContextId())
                    .getPolicy().isCanViewCodeOthers();
        } catch (Exception ignored) {
            return false;
        }
    }

    private boolean canManageContext(Long userId, SubmissionEntity entity) {
        try {
            return contextResolver.resolveForSolve(userId, entity.getProblemId(), entity.getContextType(), entity.getContextId())
                    .getPolicy().isCanManageContext();
        } catch (Exception ignored) {
            return false;
        }
    }

    private boolean resultHiddenOf(Long userId, SubmissionView view) {
        Integer problemId = parseNullableInt(view.problemId());
        if (problemId == null) return false;
        return resultHiddenPolicy.isHidden(userId, problemId, view.contextType(), view.contextId(),
                view.submittedAt() == null ? null : view.submittedAt().toString());
    }

    private boolean resultHiddenOf(Long userId, SubmissionEntity entity) {
        if (entity.getProblemId() == null) return false;
        return resultHiddenPolicy.isHidden(userId, entity.getProblemId(), entity.getContextType(), entity.getContextId(),
                entity.getSubmittedAt() == null ? null : entity.getSubmittedAt().toString());
    }

    /** 批量 JOIN 用户表填充提交者显示名与头像（单次 IN 查；realName→handle→username→userId 兜底） */
    private List<SubmissionView> fillSubmitters(List<SubmissionView> items) {
        if (items.isEmpty()) return items;
        List<Long> userIds = items.stream().map(SubmissionView::userId).filter(Objects::nonNull)
                .map(SubmissionService::parseLongId).filter(Objects::nonNull).distinct().toList();
        if (userIds.isEmpty()) return items;
        Map<Long, UserEntity> users = userMapper.selectBatchIds(userIds).stream()
                .collect(Collectors.toMap(UserEntity::getId, java.util.function.Function.identity()));
        return items.stream().map(item -> {
            UserEntity u = users.get(parseLongId(item.userId()));
            if (u == null) return item;
            String name = firstNonBlank(u.getRealName(), u.getHandle(), u.getUsername(), item.userId());
            return item.withUserInfo(name, u.getAvatarText(), u.getAvatarUrl());
        }).toList();
    }

    private static Long parseLongId(String raw) {
        try { return raw == null ? null : Long.valueOf(raw); } catch (NumberFormatException ignored) { return null; }
    }

    private static String firstNonBlank(String... values) {
        for (String value : values) if (value != null && !value.isBlank()) return value;
        return null;
    }

    private SubmissionView maskSubmissionView(SubmissionView view, boolean resultHidden) {
        if (view == null) return null;
        if (resultHidden) {
            return new SubmissionView(
                    view.id(), view.userId(), view.problemId(), view.problemTitle(), view.problemDifficulty(),
                    view.contextType(), view.contextId(), view.language(), view.code(),
                    "SUBMITTED", null, null, null, List.of(), view.submittedAt(), null, null, null,
                    null, null, null
            );
        }
        return view;
    }

    private SubmissionView redactContestListing(SubmissionView view) {
        if (view == null) return null;
        return new SubmissionView(
                view.id(), view.userId(), view.problemId(), view.problemTitle(), view.problemDifficulty(),
                view.contextType(), view.contextId(), view.language(), null,
                view.verdict(), view.score(), view.timeMs(), view.memoryKb(), view.testcaseResults(),
                view.submittedAt(), view.compileOutput(), view.judgeStatus(), view.judgedAt(),
                view.userName(), view.userAvatar(), view.avatarUrl());
    }

    private Integer parseNullableInt(String raw) {
        if (raw == null || raw.isBlank()) return null;
        try {
            return Integer.parseInt(raw);
        } catch (NumberFormatException ex) {
            return null;
        }
    }

    private void updateProblemStats(ProblemEntity problem, boolean ac) {
        submissionMapper.incrementStats(problem.getId(), ac ? 1 : 0);
    }

    private void applyContestSubmissionKind(SubmissionEntity submission, String contextType, ContextPolicy policy) {
        // practice 追加（docs/23）：练习场提交需 contestRunKind/contestScoreEligible 以区分
        // 管理员 admin_test 验题提交（不计进度）；仅扩充允许的 contextType，不影响既有行为。
        if (!"contest".equalsIgnoreCase(contextType)
                && !"homework".equalsIgnoreCase(contextType)
                && !"exam".equalsIgnoreCase(contextType)
                && !"practice".equalsIgnoreCase(contextType)) return;
        // 比赛/作业/考试/练习场提交都计入各自榜单/进度（练习场由 practice 模块按 contextId 归集）
        submission.setContestRunKind(policy == null || policy.getContestRunKind() == null ? "official" : policy.getContestRunKind());
        submission.setContestScoreEligible(policy == null || policy.getContestRunKind() == null ? true : policy.isContestScoreEligible());
    }

    private boolean isAdminTestSubmission(SubmissionEntity submission) {
        return submission != null && "admin_test".equals(submission.getContestRunKind());
    }

    // ── 重判 (Rejudge) ──

    /**
     * 预览单提交重判的影响范围。
     * 重判保留原提交编号、上下文和提交时间，以新代次入队。
     */
    public RejudgePreview previewSubmissionRejudge(Long userId, boolean canManageAll, String submissionId) {
        SubmissionEntity original = submissionMapper.selectById(submissionId);
        if (original == null) throw ApiException.notFound("提交不存在");
        // 权限: 本人或管理员
        if (!canManageAll && !original.getUserId().equals(userId)) {
            throw ApiException.forbidden("只能重判自己的提交");
        }
        return buildSubmissionPreview(original);
    }

    /**
     * 预览题目全量重判的影响范围(超管)。
     * 列出该题所有提交,按 context 分组,统计 verdict 分布。
     */
    public RejudgePreview previewProblemRejudge(boolean canManageAll, Integer problemId) {
        if (!canManageAll) throw ApiException.forbidden("需要超管/管理员权限");

        // SQL 侧聚合（verdict 分布 + context 分组），避免把该题全部提交整行拉回内存
        Long total = submissionMapper.selectCount(new com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper<SubmissionEntity>()
                .eq(SubmissionEntity::getProblemId, problemId));
        if (total == null || total == 0) throw ApiException.notFound("该题目暂无提交");

        Map<String, Long> byVerdict = new java.util.HashMap<>();
        for (Map<String, Object> row : submissionMapper.selectVerdictDistribution(problemId)) {
            String verdict = str(row, "verdict");
            byVerdict.put(verdict, ((Number) row.get("cnt")).longValue());
        }
        long ac = byVerdict.getOrDefault("AC", 0L), wa = byVerdict.getOrDefault("WA", 0L),
                tle = byVerdict.getOrDefault("TLE", 0L), mle = byVerdict.getOrDefault("MLE", 0L),
                re = byVerdict.getOrDefault("RE", 0L), ce = byVerdict.getOrDefault("CE", 0L),
                pa = byVerdict.getOrDefault("PA", 0L), pending = byVerdict.getOrDefault("PENDING", 0L);
        // HashSet.contains 允许 null（verdict 为 NULL 的分组归入 other）
        java.util.Set<String> knownVerdicts = new java.util.HashSet<>(
                java.util.List.of("AC", "WA", "TLE", "MLE", "RE", "CE", "PA", "PENDING"));
        long other = byVerdict.entrySet().stream()
                .filter(e -> !knownVerdicts.contains(e.getKey()))
                .mapToLong(Map.Entry::getValue).sum();

        java.util.List<RejudgePreview.ContextGroup> groups = new java.util.ArrayList<>();
        for (Map<String, Object> row : submissionMapper.selectContextGroups(problemId)) {
            groups.add(RejudgePreview.ContextGroup.builder()
                    .contextType(str(row, "contextType"))
                    .contextId(str(row, "contextId"))
                    .contextName(null)
                    .submissionCount(((Number) row.get("cnt")).intValue())
                    .build());
        }

        return RejudgePreview.builder()
                .totalSubmissions(total.intValue())
                .affectedContexts(groups.size())
                .groups(groups)
                .verdictDistribution(RejudgePreview.VerdictDistribution.builder()
                        .ac((int) ac).wa((int) wa).tle((int) tle).mle((int) mle)
                        .re((int) re).ce((int) ce).pa((int) pa).pending((int) pending).other((int) other)
                        .build())
                .build();
    }

    /**
     * 执行单提交重判: 在原子提交上重置状态 → 入判题队列(priority=3)。
     * 原地更新,不新建提交记录(提交时间不变,只改结果)。
     */
    public String rejudgeSubmission(Long userId, boolean canManageAll, String submissionId) {
        SubmissionEntity original = submissionMapper.selectById(submissionId);
        if (original == null) throw ApiException.notFound("提交不存在");
        if (!canManageAll && !original.getUserId().equals(userId)) {
            throw ApiException.forbidden("只能重判自己的提交");
        }
        doRejudge(original);
        return original.getId();
    }

    /** 执行题目全量重判(超管): 该题所有提交原地重新判题 */
    public int rejudgeProblem(boolean canManageAll, Integer problemId) {
        if (!canManageAll) throw ApiException.forbidden("需要超管/管理员权限");

        // 投影：doRejudge 只需要状态字段 + blank 题答案，排除 code/testcase_results 大字段
        List<SubmissionEntity> all = submissionMapper.selectList(new com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper<SubmissionEntity>()
                .select(SubmissionEntity::getId, SubmissionEntity::getUserId, SubmissionEntity::getProblemId,
                        SubmissionEntity::getTestcaseVersion, SubmissionEntity::getVerdict, SubmissionEntity::getScore,
                        SubmissionEntity::getJudgeStatus, SubmissionEntity::getRejudgeRunKind, SubmissionEntity::getAnswer,
                        SubmissionEntity::getJudgedAt)
                .eq(SubmissionEntity::getProblemId, problemId));

        // 题目重判版本 +1
        ProblemEntity p = problemMapper.selectById(problemId);
        if (p != null) {
            problemMapper.update(null, Wrappers.<ProblemEntity>lambdaUpdate().eq(ProblemEntity::getId, problemId)
                    .setSql("rejudge_version=COALESCE(rejudge_version,0)+1"));
        }

        // 题目 type 循环外查一次（原实现对每条提交重复 selectById）
        String problemType = p == null ? "program" : p.getType();
        int count = 0;
        for (SubmissionEntity sub : all) {
            try {
                doRejudge(sub, problemType);
                count++;
            } catch (Exception e) {
                log.warn("rejudge submission {} failed: {}", sub.getId(), e.getMessage());
            }
        }
        // 全量重判完成后统一重算题目统计（覆盖所有 verdict 翻转场景）
        transactions.executeWithoutResult(status -> submissionMapper.recalculateStats(problemId));
        log.info("rejudge problem={} total={} succeeded={}", problemId, all.size(), count);
        return count;
    }

    /**
     * 核心重判逻辑: 在原子提交上重置状态 → priority=3 入队。
     * 不新建记录,提交时间保持不变。
     */
    private void doRejudge(SubmissionEntity original) {
        doRejudge(original, getProblemType(original.getProblemId()));
    }

    /** problemType 由调用方传入，批量重判场景避免循环内逐条 selectById */
    private void doRejudge(SubmissionEntity original, String problemType) {
        JudgeTaskEntity task = transactions.execute(status -> {
            String id = original.getId();
            judgeTaskMapper.lockTask(id);
            if (judgeTaskMapper.lockSubmission(id) == null) throw ApiException.notFound("提交不存在");
            submissionMapper.clearTestcaseResults(id);
            SubmissionEntity current = submissionMapper.selectById(id);
            ProblemEntity problem = problemMapper.selectById(current.getProblemId());
            if (problem == null) throw ApiException.notFound("题目不存在");
            submissionMapper.update(null, Wrappers.<SubmissionEntity>lambdaUpdate()
                    .eq(SubmissionEntity::getId, id)
                    .set(SubmissionEntity::getVerdict, "PENDING").set(SubmissionEntity::getScore, 0)
                    .set(SubmissionEntity::getJudgeStatus, "queued").set(SubmissionEntity::getRejudgeRunKind, "rejudge")
                    .set(SubmissionEntity::getTimeMs, null).set(SubmissionEntity::getMemoryKb, null)
                    .set(SubmissionEntity::getCompileOutput, null).set(SubmissionEntity::getTestcaseResults, null)
                    .set(SubmissionEntity::getJudgedAt, null).set(SubmissionEntity::getJudgeNodeId, null)
                    .set(SubmissionEntity::getTestcaseVersion, problem.getTestcaseVersion()));
            if ("blank".equals(problemType)) {
                rejudgeBlankSync(submissionMapper.selectById(id));
                return null;
            }
            return enqueueJudgeTask(id, problem, 3);
        });
        if (task != null) dispatcher.wake(task);
    }

    /**
     * blank 同步重判: 在原子提交上直接更新结果。
     */
    private void rejudgeBlankSync(SubmissionEntity original) {
        ProblemEntity problem = problemMapper.selectById(original.getProblemId());
        if (problem == null) throw ApiException.notFound("题目不存在");

        int score = blankScore(problem, original.getAnswer());
        original.setVerdict(score > 0 ? "AC" : "WA");
        original.setScore(score);
        original.setTestcaseVersion(problem.getTestcaseVersion());
        original.setJudgeStatus("finished");
        original.setRejudgeRunKind("submit");
        original.setJudgedAt(OffsetDateTime.now());
        submissionMapper.updateById(original);

        // 重判后 verdict 可能翻转，全量重算题目统计
        submissionMapper.recalculateStats(original.getProblemId());
        afterCommit(() -> publishJudged(original, true));
    }

    /** 入判题队列(幂等: 先删旧记录再插入,防止重判时主键冲突) */
    private JudgeTaskEntity enqueueJudgeTask(String id, ProblemEntity problem, int priority) {
        judgeTaskMapper.deleteById(id);
        JudgeTaskEntity task = new JudgeTaskEntity();
        task.setId(id);
        task.setSubmissionId(id);
        task.setGeneration(judgeTaskMapper.nextGeneration());
        task.setRunKind("rejudge");
        task.setPriority(priority);
        task.setTestcaseId(problem.getTestcaseId());
        task.setTestcaseVersion(problem.getTestcaseVersion());
        task.setAttempts(0);
        task.setEnqueuedAt(OffsetDateTime.now());
        judgeTaskMapper.insert(task);
        return task;
    }

    private void afterCommit(Runnable action) {
        org.springframework.transaction.support.TransactionSynchronizationManager.registerSynchronization(
                new org.springframework.transaction.support.TransactionSynchronization() {
                    @Override public void afterCommit() { action.run(); }
                });
    }

    private String getProblemType(Integer problemId) {
        ProblemEntity p = problemMapper.selectById(problemId);
        return p == null ? "program" : p.getType();
    }

    // ── Preview 构建 ──

    private RejudgePreview buildSubmissionPreview(SubmissionEntity sub) {
        RejudgePreview.VerdictDistribution dist = countVerdicts(java.util.List.of(sub));
        return RejudgePreview.builder()
                .totalSubmissions(1)
                .affectedContexts(1)
                .groups(java.util.List.of(RejudgePreview.ContextGroup.builder()
                        .contextType(sub.getContextType())
                        .contextId(sub.getContextId())
                        .contextName(null)
                        .submissionCount(1)
                        .build()))
                .verdictDistribution(dist)
                .build();
    }

    private RejudgePreview.VerdictDistribution countVerdicts(List<SubmissionEntity> list) {
        int ac = 0, wa = 0, tle = 0, mle = 0, re = 0, ce = 0, pa = 0, pending = 0, other = 0;
        for (SubmissionEntity s : list) {
            switch (s.getVerdict()) {
                case "AC" -> ac++;
                case "WA" -> wa++;
                case "TLE" -> tle++;
                case "MLE" -> mle++;
                case "RE" -> re++;
                case "CE" -> ce++;
                case "PA" -> pa++;
                case "PENDING" -> pending++;
                default -> other++;
            }
        }
        return RejudgePreview.VerdictDistribution.builder()
                .ac(ac).wa(wa).tle(tle).mle(mle).re(re).ce(ce).pa(pa).pending(pending).other(other)
                .build();
    }

    private String str(Map<String, Object> m, String k, String def) {
        Object v = m.get(k);
        return v == null ? def : String.valueOf(v);
    }

    private String str(Map<String, Object> m, String k) {
        Object v = m.get(k);
        return v instanceof String s && !s.isBlank() ? s : null;
    }

    /** 解析 payload 里的整数 ID(兼容 String/Number 输入). 返回 null 表示无效/缺失. */
    private static Integer parseIntObj(Object v) {
        if (v == null) return null;
        if (v instanceof Number n) return n.intValue();
        String raw = String.valueOf(v).trim();
        if (raw.isEmpty()) return null;
        if ((raw.startsWith("P") || raw.startsWith("p")) && raw.length() > 1) {
            raw = raw.substring(1);
        }
        try { return Integer.parseInt(raw); }
        catch (NumberFormatException e) { return null; }
    }

    /**
     * 函数题三段式拼接：wrapperPre + 用户代码 + wrapperPost。
     * 兼容旧数据（仅有 wrapper 字段时等价于 wrapperPost）。
     * 拼接结果不落库，仅用于运行时编译。
     */
    @SuppressWarnings("unchecked")
    private String assembleFunctionCode(ProblemEntity problem, String language, String userCode) {
        Map<String, Object> jc = problem.getJudgeConfig();
        if (jc == null || !(jc.get("functionTemplates") instanceof Map<?, ?> ft)) {
            return userCode;
        }
        Object tmpl = ft.get(language);
        if (!(tmpl instanceof Map<?, ?> t)) return userCode;

        String pre = t.get("wrapperPre") instanceof String s ? s : "";
        // 新字段 wrapperPost 优先，旧字段 wrapper 兜底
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
