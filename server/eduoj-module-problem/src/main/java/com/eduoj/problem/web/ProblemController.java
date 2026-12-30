package com.eduoj.problem.web;

import com.eduoj.common.api.ApiResponse.PageInfo;
import com.eduoj.common.api.ApiResponse;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.common.security.Capability;
import com.eduoj.common.util.ProblemIds;
import com.eduoj.problem.dto.ProblemBankProgressView;
import com.eduoj.problem.dto.ProblemListResult;
import com.eduoj.problem.dto.ProblemSolveEnvelope;
import com.eduoj.problem.dto.ProblemView;
import com.eduoj.problem.service.ProblemService;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * 题目接口(01 §6)。P1 覆盖题库列表/详情/随机 + 管理端 CRUD/发布/审核。
 * 路径与前端 web/src/shared/api/endpoints.ts 对齐。
 */
@RestController
@RequestMapping("/api/problems")
@RequiredArgsConstructor
public class ProblemController {

    private final ProblemService problemService;

    @GetMapping
    public ApiResponse<List<ProblemView>> list(@AuthenticationPrincipal AuthPrincipal me,
                                               @RequestParam Map<String, String> query) {
        if (me == null && ("mine".equals(query.get("owner")) || "all".equals(query.get("owner")))) {
            throw new ApiException(ErrorCode.UNAUTHORIZED, "需要登录");
        }
        boolean canAll = me != null && me.can(Capability.PROBLEM_MANAGE_ALL);
        Long userId = me == null ? null : me.userId();
        ProblemListResult result = problemService.list(userId, canAll, query);
        return ApiResponse.page(result.items(), new PageInfo(result.pageNo(), result.pageSize(), result.total()), result.meta());
    }

    @GetMapping("/my-progress")
    public ApiResponse<ProblemBankProgressView> myProgress(@AuthenticationPrincipal AuthPrincipal me) {
        return ApiResponse.ok(problemService.myProgress(me == null ? null : me.userId()));
    }

    @GetMapping("/random")
    public ApiResponse<ProblemView> random(@AuthenticationPrincipal AuthPrincipal me,
                                           @RequestParam(required = false, name = "mode") String mode) {
        return ApiResponse.ok(problemService.random(me == null ? null : me.userId(), mode));
    }

    @GetMapping("/{id}")
    public ApiResponse<ProblemView> get(@AuthenticationPrincipal AuthPrincipal me,
                                        @PathVariable("id") String idRaw) {
        int id = ProblemIds.require(idRaw);
        boolean canAll = me != null && me.can(Capability.PROBLEM_MANAGE_ALL);
        Long userId = me == null ? null : me.userId();
        return ApiResponse.ok(problemService.get(userId, canAll, id));
    }

    /**
     * 草稿保存(V15, FR-P0232): 防抖 2–3s 前端触发,按场景区分(user,problem,context),
     * 不产生提交记录。登录态接口,匿名直接返回 200 不做任何事。
     */
    @PatchMapping("/{id}/draft")
    public ApiResponse<Boolean> saveDraft(@AuthenticationPrincipal AuthPrincipal me,
                                          @PathVariable("id") String idRaw,
                                          @RequestBody Map<String, Object> body) {
        int id = ProblemIds.require(idRaw);
        // A queued save must never follow a login change into another account.
        if (body.containsKey("expectedUserId") && (me == null
                || !String.valueOf(me.userId()).equals(body.get("expectedUserId")))) {
            throw ApiException.forbidden("登录用户已变更，请重新打开题目");
        }
        if (me != null) {
            String contextType = body.get("contextType") instanceof String s && !s.isBlank() ? s : "public";
            String contextId = body.get("contextId") instanceof String s ? s : null;
            String language = body.get("language") instanceof String s ? s : "cpp17";
            String code = body.get("code") instanceof String s ? s : "";
            problemService.saveDraft(me.userId(), id, contextType, contextId, language, code);
        }
        return ApiResponse.ok(Boolean.TRUE);
    }

    /**
     * 做题页统一响应。返回题目快照 + 提交策略 + 用户状态 + 导航。
     *
     * <p>安全校验(接口总约定 §14):<ol>
     *   <li>题目存在性 → 404</li>
     *   <li>contextType 合法性 + 上下文权限 → 由 {@link com.eduoj.common.security.SubmissionContextResolver} 处理</li>
     *   <li>非法 contextId 不静默忽略 → contest/homework/exam 返回 501(阶段 0 未实现)</li>
     * </ol>
     *
     * @param id          题目 ID
     * @param contextType 场景类型（public/course/homework/contest/exam），默认 public
     * @param contextId   场景 ID（比赛/作业/考试 ID），public 不传
     * @param me          当前用户（未登录为 null）
     */
    @GetMapping("/{id}/solve")
    public ApiResponse<ProblemSolveEnvelope> solve(@PathVariable("id") String idRaw,
                                                   @RequestParam(name = "contextType", required = false, defaultValue = "public") String contextType,
                                                   @RequestParam(name = "contextId", required = false) String contextId,
                                                   @AuthenticationPrincipal AuthPrincipal me) {
        int id = ProblemIds.require(idRaw);
        Long userId = me == null ? null : me.userId();
        // 经 resolver 校验上下文权限(失败直接抛 ApiException → 被全局异常处理器转 HTTP 状态码)
        var policy = problemService.resolveContext(userId, id, contextType, contextId);
        return ApiResponse.ok(problemService.getForSolve(userId, id, contextType, contextId, policy));
    }

    @PostMapping
    public ApiResponse<ProblemView> create(@AuthenticationPrincipal AuthPrincipal me,
                                           @RequestBody(required = false) Map<String, Object> payload) {
        return ApiResponse.ok(problemService.create(me.userId(),
                me.roles(),
                me.can(Capability.PROBLEM_MANAGE_ALL),
                payload == null ? new HashMap<>() : payload));
    }

    /**
     * 比赛/课程题复制到我的题库（context → asset）。需登录；仅题目作者或管理员可操作。
     * body 可选 manageScope（teacher/admin，决定复制归属域）。
     */
    @PostMapping("/{id}/copy-to-asset")
    public ApiResponse<ProblemView> copyToAsset(@AuthenticationPrincipal AuthPrincipal me,
                                                @PathVariable("id") String idRaw,
                                                @RequestBody(required = false) Map<String, Object> body) {
        if (me == null) throw ApiException.unauthorized();
        String manageScope = body != null && body.get("manageScope") instanceof String s ? s : null;
        return ApiResponse.ok(problemService.copyContextToAsset(
                me.userId(), me.roles(), me.can(Capability.PROBLEM_MANAGE_ALL),
                ProblemIds.require(idRaw), manageScope));
    }

    @PatchMapping("/{id}")
    public ApiResponse<ProblemView> update(@AuthenticationPrincipal AuthPrincipal me, @PathVariable("id") String idRaw,
                                           @RequestBody Map<String, Object> patch) {
        int id = ProblemIds.require(idRaw);
        return ApiResponse.ok(problemService.update(me.userId(), me.can(Capability.PROBLEM_MANAGE_ALL), id, patch));
    }

    @DeleteMapping("/{id}")
    public ApiResponse<Boolean> delete(@AuthenticationPrincipal AuthPrincipal me, @PathVariable("id") String idRaw) {
        int id = ProblemIds.require(idRaw);
        return ApiResponse.ok(problemService.delete(me.userId(), me.can(Capability.PROBLEM_MANAGE_ALL), id));
    }

    @PostMapping("/{id}/publish")
    public ApiResponse<ProblemView> publish(@AuthenticationPrincipal AuthPrincipal me, @PathVariable("id") String idRaw) {
        int id = ProblemIds.require(idRaw);
        return ApiResponse.ok(problemService.publish(me.userId(), me.can(Capability.PROBLEM_MANAGE_ALL), id));
    }

    @PostMapping("/{id}/retire")
    public ApiResponse<ProblemView> retire(@AuthenticationPrincipal AuthPrincipal me, @PathVariable("id") String idRaw) {
        int id = ProblemIds.require(idRaw);
        return ApiResponse.ok(problemService.retire(me.userId(), me.can(Capability.PROBLEM_MANAGE_ALL), id));
    }

    /** 提交审核:P1 简化为置回 draft 等待审核(审批单模型后续补) */
    @PostMapping("/{id}/submit-review")
    public ApiResponse<ProblemView> submitReview(@AuthenticationPrincipal AuthPrincipal me, @PathVariable("id") String idRaw) {
        int id = ProblemIds.require(idRaw);
        return ApiResponse.ok(problemService.submitReview(me.userId(), me.can(Capability.PROBLEM_MANAGE_ALL), id));
    }

    /** 编译题目的 SPJ 代码（仅题目编辑者可调用）。请求 body 传入当前源码和语言，后端直接编译（无需先保存）。 */
    @PostMapping("/{id}/test-spj")
    public ApiResponse<ProblemService.TestSpjResponse> testSpj(@AuthenticationPrincipal AuthPrincipal me,
                                                              @PathVariable("id") String idRaw,
                                                              @RequestBody(required = false) ProblemService.TestSpjRequest body) {
        int id = ProblemIds.require(idRaw);
        return ApiResponse.ok(problemService.testSpjCompile(id, body));
    }

    @PostMapping("/{id}/review/pass")
    public ApiResponse<ProblemView> reviewPass(@AuthenticationPrincipal AuthPrincipal me, @PathVariable("id") String idRaw) {
        int id = ProblemIds.require(idRaw);
        return ApiResponse.ok(problemService.review(me.can(Capability.PROBLEM_REVIEW_PUBLIC), id, true));
    }

    @PostMapping("/{id}/review/reject")
    public ApiResponse<ProblemView> reviewReject(@AuthenticationPrincipal AuthPrincipal me, @PathVariable("id") String idRaw) {
        int id = ProblemIds.require(idRaw);
        return ApiResponse.ok(problemService.review(me.can(Capability.PROBLEM_REVIEW_PUBLIC), id, false));
    }

    @PostMapping("/{id}/public-visibility")
    public ApiResponse<ProblemView> setPublicVisibility(@AuthenticationPrincipal AuthPrincipal me,
                                                        @PathVariable("id") String idRaw,
                                                        @RequestBody Map<String, Object> body) {
        int id = ProblemIds.require(idRaw);
        boolean publicVisible = body.get("publicVisible") instanceof Boolean b
                ? b
                : Boolean.parseBoolean(String.valueOf(body.getOrDefault("publicVisible", "false")));
        return ApiResponse.ok(problemService.setPublicVisibility(me.can(Capability.PROBLEM_MANAGE_ALL), id, publicVisible));
    }
}
