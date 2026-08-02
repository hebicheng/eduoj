package com.eduoj.problem.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.eduoj.problem.entity.DraftEntity;
import com.eduoj.problem.mapper.DraftMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.time.OffsetDateTime;

/**
 * 草稿存储服务(V15, FR-P0232)。
 * - save: 按(user,problem,context)唯一键 upsert 语言+代码
 * - find: 读取草稿,无则返回 null
 * 不产生提交记录,与 submissions 表完全解耦。
 */
@Service
@RequiredArgsConstructor
public class DraftService {

    private final DraftMapper draftMapper;

    /** 防抖 2–3s 前端触发;服务端直接 upsert */
    public void saveDraft(Long userId, Integer problemId, String contextType, String contextId,
                          String language, String code) {
        DraftEntity existing = draftMapper.selectByUserProblemContext(userId, problemId, contextType,
                emptyToNull(contextType, contextId));
        if (existing != null) {
            existing.setLanguage(language);
            existing.setCode(code);
            existing.setUpdatedAt(OffsetDateTime.now());
            draftMapper.updateById(existing);
        } else {
            DraftEntity d = new DraftEntity();
            d.setUserId(userId);
            d.setProblemId(problemId);
            d.setContextType(contextType == null ? "public" : contextType);
            d.setContextId(contextId);
            d.setLanguage(language);
            d.setCode(code == null ? "" : code);
            d.setUpdatedAt(OffsetDateTime.now());
            d.setCreatedAt(OffsetDateTime.now());
            draftMapper.insert(d);
        }
    }

    /** 读取草稿,不存在返回 null */
    public DraftEntity findDraft(Long userId, Integer problemId, String contextType, String contextId) {
        return draftMapper.selectByUserProblemContext(userId, problemId, contextType,
                emptyToNull(contextType, contextId));
    }

    /** public 场景 contextId 在 DB 存 NULL,参数传 null 匹配 */
    private static String emptyToNull(String contextType, String contextId) {
        return "public".equals(contextType) ? null : contextId;
    }
}
