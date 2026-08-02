package com.eduoj.problem.web;

import com.eduoj.common.api.ApiResponse;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.problem.dto.CommentView;
import com.eduoj.problem.dto.DiscussionView;
import com.eduoj.problem.entity.DiscussionEntity;
import com.eduoj.problem.entity.ProblemEntity;
import com.eduoj.problem.mapper.DiscussionMapper;
import com.eduoj.problem.mapper.ProblemMapper;
import com.eduoj.problem.service.DiscussionService;
import com.eduoj.problem.service.DiscussionService.VoteResult;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/**
 * 讨论点赞 + 讨论评论。
 * 与前端 endpoints.ts 对齐:
 *   POST /api/discussions/{id}/upvote
 *   GET  /api/discussions/{id}/comments
 *   POST /api/discussions/{id}/comments
 *
 * 题解侧评论见 SolutionInteractionController(/api/solutions/{id}/comments)。
 */
@RestController
@RequestMapping("/api/discussions")
@RequiredArgsConstructor
public class DiscussionInteractionController {

    private final DiscussionService discussionService;
    private final DiscussionMapper discussionMapper;
    private final ProblemMapper problemMapper;

    @PostMapping("/{id}/upvote")
    public ApiResponse<Map<String, Object>> vote(@AuthenticationPrincipal AuthPrincipal me,
                                                 @PathVariable("id") String discussionId) {
        if (me == null) throw new ApiException(ErrorCode.UNAUTHORIZED, "需要登录");
        ensureDiscussionReadable(discussionId, me);
        VoteResult r = discussionService.vote(me.userId(), discussionId);
        return ApiResponse.ok(Map.of("upvoteCount", r.upvoteCount(), "myUpvoted", r.myUpvoted()));
    }

    @GetMapping("/{id}/comments")
    public ApiResponse<List<CommentView>> listComments(@AuthenticationPrincipal AuthPrincipal me,
                                                       @PathVariable("id") String parentId) {
        ensureDiscussionReadable(parentId, me);
        return ApiResponse.ok(discussionService.listComments("discussions", parentId));
    }

    @PostMapping("/{id}/comments")
    public ApiResponse<CommentView> createComment(@AuthenticationPrincipal AuthPrincipal me,
                                                  @PathVariable("id") String discussionId,
                                                  @RequestBody Map<String, Object> body) {
        if (me == null) throw new ApiException(ErrorCode.UNAUTHORIZED, "需要登录");
        ensureDiscussionReadable(discussionId, me);
        String content = body.get("contentMarkdown") instanceof String s ? s : "";
        // parentId:body 中可选传入(回复某条评论),否则默认回复讨论本身(路径 id)
        String parentId = body.get("parentId") instanceof String s && !s.isBlank() && !s.equals(discussionId) ? s : discussionId;
        return ApiResponse.ok(discussionService.createComment(me.userId(), "discussions", parentId, content));
    }

    // ── 讨论更新 / 删除 ──

    @PatchMapping("/{id}")
    public ApiResponse<DiscussionView> updateDiscussion(@AuthenticationPrincipal AuthPrincipal me,
                                                       @PathVariable("id") String discussionId,
                                                       @RequestBody Map<String, Object> body) {
        if (me == null) throw new ApiException(ErrorCode.UNAUTHORIZED, "需要登录");
        String title = body.get("title") instanceof String s ? s : null;
        String content = body.get("contentMarkdown") instanceof String s ? s : "";
        return ApiResponse.ok(discussionService.updateDiscussion(me.userId(), discussionId, title, content));
    }

    @DeleteMapping("/{id}")
    public ApiResponse<Boolean> deleteDiscussion(@AuthenticationPrincipal AuthPrincipal me,
                                                @PathVariable("id") String discussionId) {
        if (me == null) throw new ApiException(ErrorCode.UNAUTHORIZED, "需要登录");
        discussionService.deleteDiscussion(me.userId(), discussionId, isAdmin(me));
        return ApiResponse.ok(true);
    }

    // ── 评论删除 ──

    @DeleteMapping("/comments/{commentId}")
    public ApiResponse<Boolean> deleteComment(@AuthenticationPrincipal AuthPrincipal me,
                                              @PathVariable("commentId") String commentId) {
        if (me == null) throw new ApiException(ErrorCode.UNAUTHORIZED, "需要登录");
        discussionService.deleteComment(me.userId(), commentId, isAdmin(me));
        return ApiResponse.ok(true);
    }

    private static boolean isAdmin(AuthPrincipal me) {
        return me.roles().contains("admin") || me.roles().contains("super");
    }

    private void ensureDiscussionReadable(String discussionId, AuthPrincipal me) {
        DiscussionEntity discussion = discussionMapper.selectById(discussionId);
        if (discussion == null) throw ApiException.notFound("讨论不存在");
        ProblemEntity problem = problemMapper.selectById(discussion.getProblemId());
        if (problem == null) throw ApiException.notFound("题目不存在");
        boolean publicReadable = "published".equals(problem.getStatus()) && "public".equals(problem.getVisibility());
        boolean ownerReadable = me != null && problem.getCreatorId() != null && problem.getCreatorId().equals(me.userId());
        boolean adminReadable = me != null && me.can(com.eduoj.common.security.Capability.PROBLEM_MANAGE_ALL);
        if (!publicReadable && !ownerReadable && !adminReadable) throw ApiException.notFound("讨论不存在");
    }
}
