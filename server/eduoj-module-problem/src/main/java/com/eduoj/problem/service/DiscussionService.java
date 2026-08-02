package com.eduoj.problem.service;

import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.problem.dto.CommentView;
import com.eduoj.problem.dto.DiscussionView;
import com.eduoj.problem.entity.CommentEntity;
import com.eduoj.problem.entity.DiscussionEntity;
import com.eduoj.problem.mapper.CommentMapper;
import com.eduoj.problem.mapper.DiscussionMapper;
import com.eduoj.problem.mapper.DiscussionVoteMapper;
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
        CommentEntity created = commentMapper.selectByIdWithAuthor(id);
        return created != null ? CommentView.from(created) : CommentView.from(c);
    }

    public record VoteResult(int upvoteCount, boolean myUpvoted) {}
}
