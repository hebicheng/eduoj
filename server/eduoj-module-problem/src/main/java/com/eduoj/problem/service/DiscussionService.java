package com.eduoj.problem.service;

import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.problem.dto.CommentView;
import com.eduoj.problem.dto.DiscussionView;
import com.eduoj.problem.entity.CommentEntity;
import com.eduoj.problem.entity.DiscussionEntity;
import com.eduoj.problem.entity.SolutionEntity;
import com.eduoj.problem.mapper.CommentMapper;
import com.eduoj.problem.mapper.DiscussionMapper;
import com.eduoj.problem.mapper.DiscussionVoteMapper;
import com.eduoj.problem.mapper.SolutionMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.time.OffsetDateTime;
import java.util.List;

/** 讨论服务(V16, FR-P0222): 社区讨论 CRUD + 点赞 + 评论 */
@Service
@RequiredArgsConstructor
public class DiscussionService {

    private final DiscussionMapper discussionMapper;
    private final CommentMapper commentMapper;
    private final DiscussionVoteMapper voteMapper;
    private final SolutionMapper solutionMapper;
    private final com.eduoj.infra.notification.service.NotificationService notificationService;

    /** 讨论列表(含作者信息,replyCount/myUpvoted 后置填充) */
    public List<DiscussionView> listDiscussions(Integer problemId, Long userId) {
        List<DiscussionEntity> rows = discussionMapper.selectByProblemWithAuthor(problemId);
        List<DiscussionView> views = rows.stream().map(DiscussionView::from).toList();
        for (DiscussionView v : views) {
            v.setReplyCount(countComments(v.getId()));
            v.setMyUpvoted(userId != null && voteMapper.exists(userId, v.getId()));
        }
        return views;
    }

    /** 数讨论下评论总数(顶层 + 回复) */
    public int countComments(String discussionId) {
        return commentMapper.selectThreadByParentWithAuthor("discussions", discussionId).size();
    }

    /** 更新讨论(本人) */
    public DiscussionView updateDiscussion(Long userId, String discussionId, String title, String contentMarkdown) {
        DiscussionEntity d = discussionMapper.selectById(discussionId);
        if (d == null) throw ApiException.notFound("讨论不存在");
        if (!d.getAuthorId().equals(userId)) throw new ApiException(ErrorCode.FORBIDDEN, "仅作者本人可编辑");
        if (contentMarkdown == null || contentMarkdown.isBlank()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "讨论内容不能为空");
        String t = (title == null || title.isBlank()) ? d.getTitle() : title.strip();
        discussionMapper.updateDiscussion(discussionId, t, contentMarkdown);
        DiscussionEntity updated = discussionMapper.selectByIdWithAuthor(discussionId);
        if (updated == null) throw ApiException.notFound("讨论不存在");
        DiscussionView view = DiscussionView.from(updated);
        view.setMyUpvoted(voteMapper.exists(userId, discussionId));
        view.setReplyCount(countComments(discussionId));
        return view;
    }

    /** 删除讨论(本人或管理员),级联删除评论 + 点赞 */
    public void deleteDiscussion(Long userId, String discussionId, boolean isAdmin) {
        DiscussionEntity d = discussionMapper.selectById(discussionId);
        if (d == null) return;
        if (!d.getAuthorId().equals(userId) && !isAdmin) throw new ApiException(ErrorCode.FORBIDDEN, "无权删除");
        // 级联删评论 + 点赞
        commentMapper.deleteByDiscussionId(discussionId);
        voteMapper.deleteByDiscussionId(discussionId);
        discussionMapper.deleteById(discussionId);
    }

    /** 删除评论(本人或管理员) */
    public void deleteComment(Long userId, String commentId, boolean isAdmin) {
        CommentEntity c = commentMapper.selectById(commentId);
        if (c == null) return;
        if (!c.getAuthorId().equals(userId) && !isAdmin) throw new ApiException(ErrorCode.FORBIDDEN, "无权删除");
        commentMapper.deleteById(commentId);
    }

    /** 发布讨论 */
    public DiscussionView createDiscussion(Long userId, Integer problemId, String title, String contentMarkdown) {
        if (title == null || title.isBlank()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "讨论标题不能为空");
        if (contentMarkdown == null || contentMarkdown.isBlank()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "讨论内容不能为空");
        String id = "d" + System.nanoTime();
        DiscussionEntity d = new DiscussionEntity();
        d.setId(id);
        d.setProblemId(problemId);
        d.setAuthorId(userId);
        d.setTitle(title.strip());
        d.setContentMarkdown(contentMarkdown);
        d.setUpvoteCount(0);
        d.setStatus("active");
        d.setCreatedAt(OffsetDateTime.now());
        d.setUpdatedAt(OffsetDateTime.now());
        discussionMapper.insert(d);
        DiscussionEntity created = discussionMapper.selectByIdWithAuthor(id);
        return created != null ? DiscussionView.from(created) : DiscussionView.from(d);
    }

    /** 标记某讨论为题解采纳态:清旧标记 → 设新标记(保证题解下只有一个已采纳) */
    public void markAdopted(Integer problemId, String discussionId) {
        discussionMapper.clearAdoptedStatus(problemId);
        discussionMapper.updateStatus(discussionId, "adopted");
        // 通知讨论作者：讨论被采纳为题解
        DiscussionEntity d = discussionMapper.selectById(discussionId);
        if (d != null && d.getAuthorId() != null) {
            notificationService.notify(d.getAuthorId(), "interact",
                    "你的讨论被采纳为题解",
                    d.getTitle() == null || d.getTitle().isBlank() ? null : "「" + d.getTitle() + "」已收录为官方题解。",
                    "/problems/" + problemId, "problem", String.valueOf(problemId), null);
        }
    }

    /** 点赞/取消点赞(幂等 toggle),返回最新计数与状态 */
    public VoteResult vote(Long userId, String discussionId) {
        DiscussionEntity d = discussionMapper.selectById(discussionId);
        if (d == null) throw ApiException.notFound("讨论不存在");
        boolean exists = voteMapper.exists(userId, discussionId);
        int delta;
        if (exists) {
            voteMapper.delete(userId, discussionId);
            delta = -1;
        } else {
            voteMapper.insert(userId, discussionId);
            delta = 1;
        }
        int newCount = Math.max(0, (d.getUpvoteCount() == null ? 0 : d.getUpvoteCount()) + delta);
        d.setUpvoteCount(newCount);
        discussionMapper.updateById(d);
        // 点赞通知（仅新增点赞、非本人）；link 精准定位题目讨论 tab 深链
        if (delta > 0 && d.getAuthorId() != null && !d.getAuthorId().equals(userId)) {
            String link = d.getProblemId() != null
                    ? "/problems/" + d.getProblemId() + "?tab=discussion&_anchor=discussion-" + discussionId
                    : null;
            notificationService.notify(d.getAuthorId(), "interact",
                    "有人赞了你的讨论", d.getTitle() == null ? null : "「" + d.getTitle() + "」", link,
                    "discussion", discussionId, userId);
        }
        return new VoteResult(newCount, !exists);
    }

    /** 评论列表(题解/讨论共用,path 区分):含顶层 + 所有回复,扁平返回 */
    public List<CommentView> listComments(String parentType, String parentId) {
        return commentMapper.selectThreadByParentWithAuthor(parentType, parentId).stream().map(CommentView::from).toList();
    }

    /** 发表评论 */
    public CommentView createComment(Long userId, String parentType, String parentId, String contentMarkdown) {
        if (contentMarkdown == null || contentMarkdown.isBlank()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "评论内容不能为空");
        String id = "c" + System.nanoTime();
        CommentEntity c = new CommentEntity();
        c.setId(id);
        c.setParentType(parentType);
        c.setParentId(parentId);
        c.setAuthorId(userId);
        c.setContentMarkdown(contentMarkdown);
        c.setCreatedAt(OffsetDateTime.now());
        commentMapper.insert(c);
        // 回复/评论通知（docs/20 P0 修复）：先判断 parentId 是否是一条评论（回复场景，无论挂讨论/题解下都通知被回复者），
        // 否则按挂载对象通知讨论/题解作者；parentType 兼容单复数（discussion/discussions/solutions/comment），
        // link 精准定位到题目讨论 tab 深链
        Long targetAuthor = null;
        String targetTitle = null;
        String targetLink = null;
        String bizId = parentId;
        CommentEntity pc = commentMapper.selectById(parentId);
        if (pc != null) {
            targetAuthor = pc.getAuthorId();
            targetTitle = "你的评论";
            targetLink = linkOfCommentParent(pc);
        } else if ("solutions".equals(parentType)) {
            SolutionEntity s = solutionMapper.selectById(parentId);
            if (s != null) {
                targetAuthor = s.getAuthorId();
                targetTitle = "你的题解";
                if (s.getProblemId() != null) {
                    bizId = String.valueOf(s.getProblemId());
                    targetLink = "/problems/" + s.getProblemId() + "?tab=discussion";
                }
            }
        } else {
            // discussion / discussions（评论讨论）
            DiscussionEntity d = discussionMapper.selectById(parentId);
            if (d != null) {
                targetAuthor = d.getAuthorId();
                targetTitle = d.getTitle();
                if (d.getProblemId() != null) {
                    bizId = String.valueOf(d.getProblemId());
                    targetLink = "/problems/" + d.getProblemId() + "?tab=discussion&_anchor=discussion-" + parentId;
                }
            }
        }
        if (targetAuthor != null && !targetAuthor.equals(userId)) {
            notificationService.notify(targetAuthor, "interact",
                    targetTitle == null || targetTitle.isBlank() ? "有人回复了你" : "有人回复了「" + targetTitle + "」",
                    null, targetLink, "discussion", bizId, userId);
        }
        CommentEntity created = commentMapper.selectByIdWithAuthor(id);
        return created != null ? CommentView.from(created) : CommentView.from(c);
    }

    public record VoteResult(int upvoteCount, boolean myUpvoted) {}

    /** 评论的跳转定位：回溯其挂载的讨论/题解，取题目讨论 tab 深链（评论挂评论最多两层） */
    private String linkOfCommentParent(CommentEntity pc) {
        if (pc == null || pc.getParentId() == null) return null;
        String pt = pc.getParentType();
        String pid = pc.getParentId();
        if ("solutions".equals(pt)) {
            SolutionEntity s = solutionMapper.selectById(pid);
            return s != null && s.getProblemId() != null
                    ? "/problems/" + s.getProblemId() + "?tab=discussion" : null;
        }
        if ("comment".equals(pt)) {
            return linkOfCommentParent(commentMapper.selectById(pid));
        }
        // discussions / discussion
        DiscussionEntity d = discussionMapper.selectById(pid);
        return d != null && d.getProblemId() != null
                ? "/problems/" + d.getProblemId() + "?tab=discussion&_anchor=discussion-" + pid
                : null;
    }
}
