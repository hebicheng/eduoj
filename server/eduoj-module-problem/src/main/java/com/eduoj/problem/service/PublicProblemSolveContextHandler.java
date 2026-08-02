package com.eduoj.problem.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.eduoj.common.security.ContextPolicy;
import com.eduoj.common.security.ProblemNavigationView;
import com.eduoj.common.security.ProblemSolveContextHandler;
import com.eduoj.common.security.ProblemSolveContextResult;
import com.eduoj.problem.entity.ProblemEntity;
import com.eduoj.problem.mapper.ProblemMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.util.List;

/**
 * public 场景做题页处理器。
 */
@Component
@RequiredArgsConstructor
public class PublicProblemSolveContextHandler implements ProblemSolveContextHandler {

    private final ProblemMapper problemMapper;
    private final PublicContextResolver publicResolver;

    @Override
    public boolean supports(String contextType) {
        return "public".equals(contextType);
    }

    @Override
    public ProblemSolveContextResult resolveForSolve(Long userId, Integer problemId, String contextType, String contextId) {
        ContextPolicy policy = publicResolver.resolveOrThrow(problemId);
        ProblemEntity current = problemMapper.selectById(problemId);
        return ProblemSolveContextResult.builder()
                .policy(policy)
                .context(null)
                .navigation(buildNavigation(current))
                .build();
    }

    private ProblemNavigationView buildNavigation(ProblemEntity current) {
        LambdaQueryWrapper<ProblemEntity> w = new LambdaQueryWrapper<ProblemEntity>()
                .eq(ProblemEntity::getKind, "asset")
                .eq(ProblemEntity::getStatus, "published")
                .and(x -> x.eq(ProblemEntity::getAssetScope, "public")
                        .or()
                        .and(y -> y.isNull(ProblemEntity::getAssetScope)
                                .eq(ProblemEntity::getVisibility, "public")))
                .orderByAsc(ProblemEntity::getDisplayIndex);
        List<ProblemEntity> list = problemMapper.selectList(w);

        int total = list.size();
        int currentIndex = -1;
        for (int i = 0; i < list.size(); i++) {
            if (list.get(i).getId().equals(current.getId())) {
                currentIndex = i;
                break;
            }
        }

        String prevId = currentIndex > 0 ? String.valueOf(list.get(currentIndex - 1).getId()) : null;
        String nextId = currentIndex >= 0 && currentIndex < total - 1 ? String.valueOf(list.get(currentIndex + 1).getId()) : null;

        return ProblemNavigationView.builder()
                .prevProblemId(prevId)
                .nextProblemId(nextId)
                .listHref("/problems")
                .total(total)
                .currentIndex(currentIndex)
                .build();
    }
}
