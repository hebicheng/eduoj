package com.eduoj.problem.web;

import com.eduoj.common.api.ApiResponse;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.common.security.Capability;
import com.eduoj.common.security.ProblemSolveContextResult;
import com.eduoj.common.util.ProblemIds;
import com.eduoj.problem.dto.DiscussionView;
import com.eduoj.problem.dto.SolutionView;
import com.eduoj.problem.entity.DiscussionEntity;
import com.eduoj.problem.entity.ProblemEntity;
import com.eduoj.problem.mapper.DiscussionMapper;
import com.eduoj.problem.mapper.ProblemMapper;
import com.eduoj.problem.service.DiscussionService;
import com.eduoj.problem.service.ProblemSolveContextResolver;
import com.eduoj.problem.service.SolutionService;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/** 讨论/题解接口(V16, FR-P0221/222)。题解唯一官方,讨论社区可采纳 */
@RestController
@RequestMapping("/api/problems")
@RequiredArgsConstructor
public class DiscussionController {

    private final DiscussionService discussionService;
    private final SolutionService solutionService;
    private final DiscussionMapper discussionMapper;
    private final ProblemMapper problemMapper;
    private final ProblemSolveContextResolver contextResolver;

    // ── 题解(唯一官方) ──

    @GetMapping("/{id}/solution")
    public ApiResponse<SolutionView> getSolution(@AuthenticationPrincipal AuthPrincipal me,
                                                 @PathVariable("id") String idRaw,
                                                 @RequestParam(value = "contextType", required = false) String contextType,
                                                 @RequestParam(value = "contextId", required = false) String contextId) {
        int id = ProblemIds.require(idRaw);
        ensureProblemInteractionReadable(id, me, contextType, contextId);
        return ApiResponse.ok(solutionService.findSolution(id).orElse(null));
    }

    /** 保存题解(题目拥有者或管理员),返回带作者信息的题解视图 */
    @PatchMapping("/{id}/solution")
    public ApiResponse<SolutionView> saveSolution(@AuthenticationPrincipal AuthPrincipal me,
                                                  @PathVariable("id") String idRaw,
                                                  @RequestBody Map<String, Object> body) {
        if (me == null) throw new ApiException(ErrorCode.UNAUTHORIZED, "需要登录");
        int id = ProblemIds.require(idRaw);
        ensureProblemEditable(id, me);
        String content = body.get("contentMarkdown") instanceof String s ? s : "";
        String language = body.get("language") instanceof String s ? s : null;
        return ApiResponse.ok(solutionService.saveSolution(me.userId(), id, content, language));
    }

    /** 删除题解(管理员) */
    @DeleteMapping("/{id}/solution")
    public ApiResponse<Boolean> deleteSolution(@AuthenticationPrincipal AuthPrincipal me,
                                               @PathVariable("id") String idRaw) {
        if (me == null) throw new ApiException(ErrorCode.UNAUTHORIZED, "需要登录");
        int id = ProblemIds.require(idRaw);
        ensureProblemEditable(id, me);
        solutionService.deleteSolution(id);
        return ApiResponse.ok(Boolean.TRUE);
    }

    /** 一键采纳讨论题为解(仅管理员):复制讨论内容到题解 + 标记讨论为已采纳 */
    @PostMapping("/{id}/solution/adopt")
    public ApiResponse<Boolean> adopt(@AuthenticationPrincipal AuthPrincipal me,
                                      @PathVariable("id") String idRaw,
                                      @RequestBody Map<String, Object> body) {
        if (me == null) throw new ApiException(ErrorCode.UNAUTHORIZED, "需要登录");
        int problemId = ProblemIds.require(idRaw);
        ensureProblemEditable(problemId, me);
        String discussionId = body.get("discussionId") instanceof String s ? s : null;
        if (discussionId != null) {
            DiscussionEntity d = discussionMapper.selectById(discussionId);
            if (d != null) {
                solutionService.adoptFromDiscussion(me.userId(), problemId, discussionId, d);
                discussionService.markAdopted(problemId, discussionId);
            }
        }
        return ApiResponse.ok(Boolean.TRUE);
    }

    // ── 讨论(社区) ──

    @GetMapping("/{id}/discussions")
    public ApiResponse<List<DiscussionView>> listDiscussions(@AuthenticationPrincipal AuthPrincipal me,
                                                             @PathVariable("id") String idRaw,
                                                             @RequestParam(value = "contextType", required = false) String contextType,
                                                             @RequestParam(value = "contextId", required = false) String contextId) {
        int id = ProblemIds.require(idRaw);
        ensureProblemInteractionReadable(id, me, contextType, contextId);
        Long userId = me != null ? me.userId() : null;
        return ApiResponse.ok(discussionService.listDiscussions(id, userId));
    }

    @PostMapping("/{id}/discussions")
    public ApiResponse<DiscussionView> createDiscussion(@AuthenticationPrincipal AuthPrincipal me,
                                                        @PathVariable("id") String idRaw,
                                                        @RequestBody Map<String, Object> body) {
        if (me == null) throw new ApiException(ErrorCode.UNAUTHORIZED, "需要登录");
        int id = ProblemIds.require(idRaw);
        String contextType = stringValue(body.get("contextType"));
        String contextId = stringValue(body.get("contextId"));
        ensureProblemInteractionReadable(id, me, contextType, contextId);
        String title = body.get("title") instanceof String s ? s : "";
        String content = body.get("contentMarkdown") instanceof String s ? s : "";
        return ApiResponse.ok(discussionService.createDiscussion(me.userId(), id, title, content));
    }

    private ProblemEntity requireProblem(Integer problemId) {
        ProblemEntity problem = problemMapper.selectById(problemId);
        if (problem == null) throw ApiException.notFound("题目不存在");
        return problem;
    }

    private void ensureProblemReadable(Integer problemId, AuthPrincipal me) {
        ProblemEntity problem = requireProblem(problemId);
        boolean publicReadable = "published".equals(problem.getStatus()) && "public".equals(problem.getVisibility());
        boolean ownerReadable = me != null && problem.getCreatorId() != null && problem.getCreatorId().equals(me.userId());
        boolean adminReadable = me != null && me.can(Capability.PROBLEM_MANAGE_ALL);
        if (!publicReadable && !ownerReadable && !adminReadable) {
            throw ApiException.notFound("题目不存在");
        }
    }

    /**
     * 题解和讨论属于做题上下文内容：比赛请求必须由上下文解析器复核，不能只靠前端隐藏 tab。
     */
    private void ensureProblemInteractionReadable(Integer problemId, AuthPrincipal me, String contextType, String contextId) {
        if (contextType == null || contextType.isBlank()) {
            ensureProblemReadable(problemId, me);
            return;
        }
        ProblemSolveContextResult resolved = contextResolver.resolveForSolve(
                me == null ? null : me.userId(), problemId, contextType, contextId);
        if (Boolean.FALSE.equals(resolved.getPolicy().getProblemDiscussionEnabled())) {
            throw new ApiException(ErrorCode.DISCUSSION_DISABLED, "本场比赛未开启答题讨论区");
        }
    }

    private String stringValue(Object value) {
        if (!(value instanceof String text)) return null;
        String trimmed = text.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    private void ensureProblemEditable(Integer problemId, AuthPrincipal me) {
        ProblemEntity problem = requireProblem(problemId);
        boolean ownerReadable = problem.getCreatorId() != null && problem.getCreatorId().equals(me.userId());
        boolean adminReadable = me.can(Capability.PROBLEM_MANAGE_ALL);
        if (!ownerReadable && !adminReadable) {
            throw new ApiException(ErrorCode.FORBIDDEN, "无权编辑该题目的题解");
        }
    }
}
