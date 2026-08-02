package com.eduoj.problem.service;

import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.common.security.ContextPolicy;
import com.eduoj.common.security.SubmissionContextResolver;
import com.eduoj.problem.entity.ProblemEntity;
import com.eduoj.problem.mapper.ProblemMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/**
 * public 上下文权限解析器(接口总约定 §14.2)。
 *
 * <p>校验链:<ol>
 *   <li>题目存在性 → 404 NOT_FOUND</li>
 *   <li>题目已发布 + 属于公共题库资产 → canSubmit</li>
 * </ol>
 *
 * <p>security note: 非公共题库资产在 public 上下文中统一视为不存在，避免通过上下文枚举私有题。
 */
@Component
@RequiredArgsConstructor
public class PublicContextResolver {

    private final ProblemMapper problemMapper;

    /**
     * 校验 public 上下文。
     *
     * @param problemId 题目 ID(存在性由调用方保证,此处再查一次仅为防御)
     * @return 允许提交的策略(public 练习不限次数、full 可见性)
     * @throws ApiException NOT_FOUND 题目不存在或不可公开访问
     */
    public ContextPolicy resolveOrThrow(Integer problemId) {
        ProblemEntity p = problemMapper.selectById(problemId);
        if (p == null) throw ApiException.notFound("题目不存在");
        ContextPolicy policy = resolvePolicy(p);
        if (!policy.isCanSubmit()) {
            throw ApiException.notFound("题目不存在");
        }
        return policy;
    }

    /**
     * 内部校验:题目是否允许在 public 上下文中被访问。
     * 仅 asset + published + (asset_scope=public 或历史 visibility=public) 允许。
     */
    public ContextPolicy resolvePolicy(ProblemEntity p) {
        boolean canSubmit = "asset".equals(normalizedKind(p.getKind()))
                && "published".equals(p.getStatus())
                && ("public".equalsIgnoreCase(p.getAssetScope())
                    || (p.getAssetScope() == null && "public".equals(p.getVisibility())));
        if (canSubmit) {
            return ContextPolicy.allowFull();
        }
        // 未发布的题目在 public 上下文中视为不可访问(不区分原因,防枚举)
        return ContextPolicy.reject("题目未发布或不可访问");
    }

    private String normalizedKind(String raw) {
        return "context".equalsIgnoreCase(raw) ? "context" : "asset";
    }
}
