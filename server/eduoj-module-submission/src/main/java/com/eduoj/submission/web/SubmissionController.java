package com.eduoj.submission.web;

import com.eduoj.common.api.ApiResponse;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.submission.dto.AckView;
import com.eduoj.submission.dto.RejudgePreview;
import com.eduoj.submission.dto.RunResultView;
import com.eduoj.submission.dto.SubmissionSummaryView;
import com.eduoj.submission.dto.SubmissionView;
import com.eduoj.submission.service.SubmissionService;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

/**
 * 提交接口(02 §6)。路径与前端 web/src/shared/api/endpoints.ts 对齐。
 * <p>
 * async 模式下 submit/run 返回 {@link AckView}（含 streamToken）；
 * sync 模式下 submit 返回 {@link SubmissionView}，run 返回 {@link RunResultView}。
 * 前端通过 instanceOf 区分路径。
 */
@RestController
@RequestMapping("/api/submissions")
@RequiredArgsConstructor
public class SubmissionController {

    private final SubmissionService submissionService;

    /**
     * 提交代码/答案(02 FR-J0101)。
     * <p>
     * async 模式：返回 {@code {data: {targetId, streamToken, judgeStatus: "queued", streamEndpoint}}}；
     * sync 模式（blank 或 eduoj.judge.async=false）：返回 {@code {data: SubmissionView}}。
     */
    @PostMapping
    public ApiResponse<Object> submit(@AuthenticationPrincipal AuthPrincipal me,
                                       HttpServletRequest request,
                                       @RequestBody Map<String, Object> body) {
        // 简单频控：同用户 1s 内去重(前端防抖 + 后端兜底，02 §9)
        requireAuth(me);
        requireContextSubmitCapability(me, body);
        String ip = request.getRemoteAddr();
        Object result = submissionService.submit(me.userId(), ip, body);
        return ApiResponse.ok(result);
    }

    /**
     * 控制台运行题目样例，不产生提交记录。
     * <p>
     * async 模式：返回 {@code {data: {targetId: runId, streamToken, judgeStatus: "queued", streamEndpoint}}}；
     * sync 模式：返回 {@code {data: RunResultView}}。
     */
    @PostMapping("/run")
    public ApiResponse<Object> run(@AuthenticationPrincipal AuthPrincipal me,
                                    @RequestBody Map<String, Object> body) {
        requireAuth(me);
        requireContextSubmitCapability(me, body);
        Object result = submissionService.run(me.userId(), body);
        return ApiResponse.ok(result);
    }

    /**
     * 提交列表(02 FR-J0205) — 分页。
     * <p>公开视图(public + 无 contextId)允许匿名访问;其他上下文需登录。
     */
    @GetMapping
    public ApiResponse<List<SubmissionView>> list(@AuthenticationPrincipal AuthPrincipal me,
                                                  @RequestParam Map<String, String> params) {
        Long userId = me == null ? null : me.userId();
        boolean canManageAll = me != null && me.can(com.eduoj.common.security.Capability.PROBLEM_MANAGE_ALL);
        var result = submissionService.list(userId, canManageAll, params);
        long total = ((Number) result.get("total")).longValue();
        long pageNo = ((Number) result.get("pageNo")).longValue();
        long pageSize = ((Number) result.get("pageSize")).longValue();
        @SuppressWarnings("unchecked")
        List<SubmissionView> items = (List<SubmissionView>) result.get("items");
        return ApiResponse.page(items, new ApiResponse.PageInfo(pageNo, pageSize, total));
    }

    @GetMapping("/summary")
    public ApiResponse<SubmissionSummaryView> summary(@AuthenticationPrincipal AuthPrincipal me,
                                                      @RequestParam Map<String, String> params) {
        Long userId = me == null ? null : me.userId();
        boolean canManageAll = me != null && me.can(com.eduoj.common.security.Capability.PROBLEM_MANAGE_ALL);
        return ApiResponse.ok(submissionService.summary(userId, canManageAll, params));
    }

    /** 提交详情 */
    @GetMapping("/{id}")
    public ApiResponse<SubmissionView> get(@AuthenticationPrincipal AuthPrincipal me,
                                            @PathVariable("id") String id) {
        return ApiResponse.ok(submissionService.get(
                me == null ? null : me.userId(), canManageAll(me), id));
    }

    // ── 重判 ──

    /** 预览单提交重判影响范围 */
    @GetMapping("/{id}/rejudge/preview")
    public ApiResponse<RejudgePreview> previewSubmissionRejudge(@AuthenticationPrincipal AuthPrincipal me,
                                                               @PathVariable("id") String id) {
        requireAuth(me);
        return ApiResponse.ok(submissionService.previewSubmissionRejudge(
                me.userId(), me.can(com.eduoj.common.security.Capability.PROBLEM_MANAGE_ALL), id));
    }

    /**
     * 执行单提交重判: 原地更新原提交(重置为 queued 状态入队)。
     * 返回确认信息(提交 ID 不变)。
     */
    @PostMapping("/{id}/rejudge")
    public ApiResponse<Map<String, String>> rejudgeSubmission(@AuthenticationPrincipal AuthPrincipal me,
                                                             @PathVariable("id") String id) {
        requireAuth(me);
        String submissionId = submissionService.rejudgeSubmission(
                me.userId(), me.can(com.eduoj.common.security.Capability.PROBLEM_MANAGE_ALL), id);
        return ApiResponse.ok(Map.of("submissionId", submissionId, "status", "queued"));
    }

    /** 预览题目全量重判影响范围(超管) */
    @GetMapping("/rejudge/problem/{problemId}/preview")
    public ApiResponse<RejudgePreview> previewProblemRejudge(@AuthenticationPrincipal AuthPrincipal me,
                                                             @PathVariable("problemId") Integer problemId) {
        requireAuth(me);
        return ApiResponse.ok(submissionService.previewProblemRejudge(
                me.can(com.eduoj.common.security.Capability.PROBLEM_MANAGE_ALL), problemId));
    }

    /** 执行题目全量重判(超管) */
    @PostMapping("/rejudge/problem/{problemId}")
    public ApiResponse<Map<String, Object>> rejudgeProblem(@AuthenticationPrincipal AuthPrincipal me,
                                                           @PathVariable("problemId") Integer problemId) {
        requireAuth(me);
        int count = submissionService.rejudgeProblem(
                me.can(com.eduoj.common.security.Capability.PROBLEM_MANAGE_ALL), problemId);
        return ApiResponse.ok(Map.of("rejudgedCount", count));
    }

    /** 查看提交代码(02 §3:本人始终可见) */
    @GetMapping("/{id}/code")
    public ApiResponse<String> getCode(@AuthenticationPrincipal AuthPrincipal me,
                                        @PathVariable("id") String id) {
        return ApiResponse.ok(submissionService.getCode(
                me == null ? null : me.userId(), canManageAll(me), id));
    }

    private static void requireAuth(AuthPrincipal me) {
        if (me == null) {
            throw new ApiException(ErrorCode.UNAUTHORIZED, "需要登录");
        }
    }

    private static boolean canManageAll(AuthPrincipal me) {
        return me != null && me.can(com.eduoj.common.security.Capability.PROBLEM_MANAGE_ALL);
    }

    private static void requireContextSubmitCapability(AuthPrincipal me, Map<String, Object> body) {
        String contextType = body == null || body.get("contextType") == null
                ? "public"
                : String.valueOf(body.get("contextType"));
        String required = "contest".equalsIgnoreCase(contextType)
                ? com.eduoj.common.security.Capability.CONTEST_SUBMIT
                : "practice".equalsIgnoreCase(contextType)
                ? com.eduoj.common.security.Capability.PRACTICE_SUBMIT
                : com.eduoj.common.security.Capability.PROBLEM_SUBMIT;
        if (!me.can(required)) {
            throw ApiException.forbidden("缺少权限: " + required);
        }
    }
}
