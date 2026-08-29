package com.eduoj.submission.dto;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.eduoj.problem.entity.ProblemEntity;
import com.eduoj.problem.mapper.ProblemMapper;
import com.eduoj.submission.entity.SubmissionEntity;

import java.time.OffsetDateTime;
import java.util.Collections;
import java.util.List;
import java.util.Map;

/**
 * 提交视图——返回给前端，与 domain.ts Submission 对齐.
 * problemTitle / problemDifficulty 通过 fromBatch() / from(e, problem) 由 SubmissionService 批量填充,
 * 免去前端再发一次 /api/problems 查询 + client-side join.
 */
public record SubmissionView(
        String id,
        String userId,
        String problemId,
        /** 题目标 JOIN 字段 — SubmissionService.list() 批量填充 */
        String problemTitle,
        /** 题目难度 JOIN 字段 */
        String problemDifficulty,
        String contextType,
        String contextId,
        String language,
        String code,
        String verdict,
        Integer score,
        Integer timeMs,
        Integer memoryKb,
        /** 逐测试点判题结果 [{tcIndex, verdict, score, timeMs, memoryKb, isSample, ...}]，列表接口不带 code */
        List<Map<String, Object>> testcaseResults,
        OffsetDateTime submittedAt,
        /** 编译错误输出（CE 时返回，截断至 16KB） */
        String compileOutput,
        /** 评测状态：queued / compiling / running / finished / failed */
        String judgeStatus,
        /** 评测完成时间 */
        OffsetDateTime judgedAt,
        /** 提交者显示名（列表接口 JOIN 用户表填充：realName→handle→username→userId） */
        String userName,
        /** 提交者文字头像首字（JOIN 用户表填充） */
        String userAvatar,
        /** 提交者头像图片 URL（JOIN 用户表填充；无则前端回退文字头像） */
        String avatarUrl
) {
    /** 单条视图不带 problem 信息(详情页题目信息来自 envelope.problem,不需本字段). */
    public static SubmissionView from(SubmissionEntity e) {
        return from(e, null);
    }

    /** 单条视图 + 题目信息. */
    public static SubmissionView from(SubmissionEntity e, ProblemEntity p) {
        return build(e, p, true);
    }

    /** 含 code 的详情视图(不带 problem — 详情页题目信息来自 envelope). */
    public static SubmissionView withCode(SubmissionEntity e) {
        return new SubmissionView(
                e.getId(),
                e.getUserId() == null ? null : String.valueOf(e.getUserId()),
                e.getProblemId() == null ? null : String.valueOf(e.getProblemId()),
                null,
                null,
                e.getContextType(),
                e.getContextId(),
                e.getLanguage(),
                e.getCode(),
                e.getVerdict(),
                e.getScore(),
                e.getTimeMs(),
                e.getMemoryKb(),
                e.getTestcaseResults(),
                e.getSubmittedAt(),
                e.getCompileOutput(),
                e.getJudgeStatus(),
                e.getJudgedAt(),
                null,
                null,
                null
        );
    }

    /**
     * 列表接口批量构建: 采出本页所有 distinct problemId,单次 IN 查拼装 Map, O(distinct) 次 DB 往返.
     * 比每提交单独查 problem(N+1) 或前端先拉全部 problems 再做 client-side join 都更省网络与内存.
     * 列表不返回 compileOutput（编译输出常含本地路径/代码片段，属详情级信息，仅详情/本人接口可见）。
     */
    public static List<SubmissionView> fromBatch(List<SubmissionEntity> entities, ProblemMapper pm) {
        if (entities.isEmpty()) return Collections.emptyList();
        // 1. 采出本批唯一的 problemId(Integer)
        List<Integer> ids = entities.stream().map(SubmissionEntity::getProblemId).distinct().toList();
        Map<Integer, ProblemEntity> pmap = ids.isEmpty()
                ? Collections.emptyMap()
                // 列表只消费 title/difficulty，投影排除 statement/samples/hints 等大字段
                : pm.selectList(new LambdaQueryWrapper<ProblemEntity>()
                        .select(ProblemEntity::getId, ProblemEntity::getTitle, ProblemEntity::getDifficulty)
                        .in(ProblemEntity::getId, ids))
                        .stream().collect(java.util.stream.Collectors.toMap(ProblemEntity::getId, x -> x));
        // 2. 逐个拼装(pmap 中无对应题时填 null — 已被删除的题)
        ProblemEntity placeholder = null;
        return entities.stream().map(e -> build(e, pmap.getOrDefault(e.getProblemId(), placeholder), false)).toList();
    }

    private static SubmissionView build(SubmissionEntity e, ProblemEntity p, boolean includeCompileOutput) {
        return new SubmissionView(
                e.getId(),
                e.getUserId() == null ? null : String.valueOf(e.getUserId()),
                e.getProblemId() == null ? null : String.valueOf(e.getProblemId()),
                p == null ? null : p.getTitle(),
                p == null ? null : p.getDifficulty(),
                e.getContextType(),
                e.getContextId(),
                e.getLanguage(),
                null, // code 不随列表返回，单独查
                e.getVerdict(),
                e.getScore(),
                e.getTimeMs(),
                e.getMemoryKb(),
                e.getTestcaseResults(),
                e.getSubmittedAt(),
                includeCompileOutput ? e.getCompileOutput() : null,
                e.getJudgeStatus(),
                e.getJudgedAt(),
                null,
                null,
                null
        );
    }

    /** 填充提交者信息（列表接口批量 JOIN 用户表后调用；详情/其他链路保持 null） */
    public SubmissionView withUserInfo(String userName, String userAvatar, String avatarUrl) {
        return new SubmissionView(
                id, userId, problemId, problemTitle, problemDifficulty,
                contextType, contextId, language, code, verdict, score, timeMs, memoryKb,
                testcaseResults, submittedAt, compileOutput, judgeStatus, judgedAt,
                userName, userAvatar, avatarUrl);
    }
}
