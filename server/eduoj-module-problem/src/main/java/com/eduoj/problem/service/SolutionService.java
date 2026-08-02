package com.eduoj.problem.service;

import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.problem.dto.SolutionView;
import com.eduoj.problem.entity.DiscussionEntity;
import com.eduoj.problem.entity.SolutionEntity;
import com.eduoj.problem.mapper.SolutionMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.time.OffsetDateTime;
import java.util.Optional;

/** 题解服务(V16, FR-P0221): 唯一官方题解 CRUD + 一键采纳讨论为题解 */
@Service
@RequiredArgsConstructor
public class SolutionService {

    private final SolutionMapper solutionMapper;

    /** 读取题解,无则返回 Optional.empty() */
    public Optional<SolutionView> findSolution(Integer problemId) {
        return Optional.ofNullable(solutionMapper.selectByProblemWithAuthor(problemId)).map(SolutionView::from);
    }

    /** 创建/更新题解(唯一官方,每题 1 条) */
    public SolutionView saveSolution(Long userId, Integer problemId, String contentMarkdown, String language) {
        if (contentMarkdown == null || contentMarkdown.isBlank()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "题解内容不能为空");
        SolutionEntity existing = solutionMapper.selectByProblemWithAuthor(problemId);
        if (existing != null) {
            existing.setContentMarkdown(contentMarkdown);
            existing.setLanguage(language);
            existing.setAuthorId(userId);
            existing.setUpdatedAt(OffsetDateTime.now());
            solutionMapper.updateById(existing);
        } else {
            String id = "s" + System.nanoTime();
            SolutionEntity s = new SolutionEntity();
            s.setId(id);
            s.setProblemId(problemId);
            s.setAuthorId(userId);
            s.setContentMarkdown(contentMarkdown);
            s.setLanguage(language);
            s.setCreatedAt(OffsetDateTime.now());
            s.setUpdatedAt(OffsetDateTime.now());
            solutionMapper.insert(s);
        }
        // 重新联表查出(带 authorName/avatarText)
        SolutionEntity saved = solutionMapper.selectByProblemWithAuthor(problemId);
        return saved != null ? SolutionView.from(saved) : null;
    }

    /** 一键采纳: 把讨论内容覆盖写入题解(仅管理员) */
    public SolutionView adoptFromDiscussion(Long userId, Integer problemId, String discussionId,
                                            DiscussionEntity discussion) {
        return saveSolution(userId, problemId, discussion.getContentMarkdown(), null);
    }

    /** 删除题解(管理员) */
    public void deleteSolution(Integer problemId) {
        SolutionEntity existing = solutionMapper.selectByProblemWithAuthor(problemId);
        if (existing != null) solutionMapper.deleteById(existing.getId());
    }
}
