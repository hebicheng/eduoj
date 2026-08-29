package com.eduoj.problem.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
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
        // 单次 selectById 同时用于策略校验与导航定位（原实现 resolveOrThrow + selectById 连查两次同一题）；
        // 校验语义与 PublicContextResolver.resolveOrThrow 一致：不存在/不可公开访问一律 NOT_FOUND
        ProblemEntity current = problemMapper.selectById(problemId);
        if (current == null) {
            throw new ApiException(ErrorCode.NOT_FOUND, "题目不存在");
        }
        ContextPolicy policy = publicResolver.resolvePolicy(current);
        if (!policy.isCanSubmit()) {
            throw new ApiException(ErrorCode.NOT_FOUND, "题目不存在");
        }
        return ProblemSolveContextResult.builder()
                .policy(policy)
                .context(null)
                .navigation(buildNavigation(current))
                .build();
    }

    private ProblemNavigationView buildNavigation(ProblemEntity current) {
        LambdaQueryWrapper<ProblemEntity> w = new LambdaQueryWrapper<ProblemEntity>()
                // 导航只需要 id/display_index/可见性判定列，投影排除题面大字段
                .select(ProblemEntity::getId, ProblemEntity::getDisplayIndex, ProblemEntity::getKind,
                        ProblemEntity::getStatus, ProblemEntity::getAssetScope, ProblemEntity::getVisibility)
                .eq(ProblemEntity::getKind, "asset")
                .eq(ProblemEntity::getStatus, "published")
                // 注意：这里必须用 or(consumer) 保持 OR 语义；若写成 or().and(y->...)
                // MyBatis-Plus 会把连接符重置为 AND，导致 asset_scope='public' AND (IS NULL...) 永假
                .and(x -> x.eq(ProblemEntity::getAssetScope, "public")
                        .or(y -> y.isNull(ProblemEntity::getAssetScope)
                                .eq(ProblemEntity::getVisibility, "public")))
                .orderByAsc(ProblemEntity::getDisplayIndex).orderByAsc(ProblemEntity::getId);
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
