package com.eduoj.problem.web;

import com.eduoj.common.api.ApiResponse;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.problem.dto.CommentView;
import com.eduoj.problem.entity.ProblemEntity;
import com.eduoj.problem.entity.SolutionEntity;
import com.eduoj.problem.mapper.ProblemMapper;
import com.eduoj.problem.mapper.SolutionMapper;
import com.eduoj.problem.service.DiscussionService;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/**
 * 题解评论(题解没有点赞)。
 * 与前端 endpoints.ts 对齐:
 *   GET  /api/solutions/{id}/comments
 *   POST /api/solutions/{id}/comments
 */
@RestController
@RequestMapping("/api/solutions")
@RequiredArgsConstructor
public class SolutionInteractionController {

    private final DiscussionService discussionService;
    private final SolutionMapper solutionMapper;
    private final ProblemMapper problemMapper;

    @GetMapping("/{id}/comments")
    public ApiResponse<List<CommentView>> listComments(@AuthenticationPrincipal AuthPrincipal me,
                                                       @PathVariable("id") String parentId) {
        ensureSolutionReadable(parentId, me);
        return ApiResponse.ok(discussionService.listComments("solutions", parentId));
    }

    @PostMapping("/{id}/comments")
    public ApiResponse<CommentView> createComment(@AuthenticationPrincipal AuthPrincipal me,
                                                  @PathVariable("id") String solutionId,
                                                  @RequestBody Map<String, Object> body) {
        if (me == null) throw new ApiException(ErrorCode.UNAUTHORIZED, "需要登录");
        ensureSolutionReadable(solutionId, me);
        String content = body.get("contentMarkdown") instanceof String s ? s : "";
        // parentId:body 中可选传入(回复某条评论),否则默认回复题解本身(路径 id)
        String parentId = body.get("parentId") instanceof String s && !s.isBlank() && !s.equals(solutionId) ? s : solutionId;
        return ApiResponse.ok(discussionService.createComment(me.userId(), "solutions", parentId, content));
    }

    private void ensureSolutionReadable(String solutionId, AuthPrincipal me) {
        SolutionEntity solution = solutionMapper.selectById(solutionId);
        if (solution == null) throw ApiException.notFound("题解不存在");
        ProblemEntity problem = problemMapper.selectById(solution.getProblemId());
        if (problem == null) throw ApiException.notFound("题目不存在");
        boolean publicReadable = "published".equals(problem.getStatus()) && "public".equals(problem.getVisibility());
        boolean ownerReadable = me != null && problem.getCreatorId() != null && problem.getCreatorId().equals(me.userId());
        boolean adminReadable = me != null && me.can(com.eduoj.common.security.Capability.PROBLEM_MANAGE_ALL);
        if (!publicReadable && !ownerReadable && !adminReadable) throw ApiException.notFound("题解不存在");
    }
}
