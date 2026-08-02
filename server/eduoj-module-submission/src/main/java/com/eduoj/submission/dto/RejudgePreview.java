package com.eduoj.submission.dto;

import lombok.Builder;
import lombok.Data;

import java.util.List;

/**
 * 重判影响范围预览(接口总约定 §14: 危险操作前必须预览)。
 * 在真正执行重判前返回,让用户确认影响范围。
 */
@Data
@Builder
public class RejudgePreview {

    /** 受影响的提交总数 */
    private int totalSubmissions;

    /** 涉及的 context 数量(比赛/作业/考试) */
    private int affectedContexts;

    /** 各 context 分组统计 */
    private List<ContextGroup> groups;

    /** 提交中 verdict 分布 */
    private VerdictDistribution verdictDistribution;

    @Data
    @Builder
    public static class ContextGroup {
        private String contextType;
        private String contextId;
        private String contextName;     // 活动名称(可获取时)
        private int submissionCount;
    }

    @Data
    @Builder
    public static class VerdictDistribution {
        private int ac;
        private int wa;
        private int tle;
        private int mle;
        private int re;
        private int ce;
        private int pa;
        private int pending;
        private int other;
    }
}
