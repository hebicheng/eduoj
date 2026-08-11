package com.eduoj.problem.dto;

import lombok.Builder;
import lombok.Data;

/**
 * 做题页统一响应(阶段 0 public 版)。
 * GET /api/problems/{id}/solve?contextType=&contextId=
 *
 * 设计目标：前端做题页不再需要猜当前场景，服务端把所有上下文信息打包返回。
 * public 版 context 为 null；比赛/作业/考试版在阶段 1+ 填充。
 *
 * 字段对齐前端 web/src/shared/types/domain.ts 的 ProblemSolveEnvelope。
 */
@Data
@Builder
public class ProblemSolveEnvelope {

    /** 题目快照（冻结版 or 最新版，public 取最新版） */
    private ProblemView problem;

    /** 场景引用信息（public 为 null） */
    private ContextProblemView context;

    /** 提交策略 */
    private SolvePolicy policy;

    /** 我的状态（全局练习状态） */
    private UserProblemState myState;

    /** 代码草稿（P1 实现，暂 null） */
    private CodeDraft myDraft;

    /** 导航信息（上一题/下一题/列表） */
    private ProblemNavigation navigation;

    /** 讨论策略 */
    private DiscussionPolicy discussionPolicy;

    /** 题解策略 */
    private SolutionPolicy solutionPolicy;

    // ── 子结构 ──

    /** 场景中的题目引用（阶段 1 比赛/作业/考试填充） */
    @Data
    @Builder
    public static class ContextProblemView {
        private String contextType;
        private String contextId;
        /** 活动 id（作业/考试 = 比赛引擎活动 id，题目列表/统计按活动查询用；与 contextId 不同） */
        private String activityId;
        private String contextTitle;   // 比赛/作业标题
        private Boolean examMode;      // 比赛考试模式：受控工作台
        private Boolean virtual;       // 虚拟参赛上下文
        private String label;          // A/B/C 编号
        private String aliasTitle;     // 上下文内别名（可覆盖原题 title）
        private Integer score;         // 该上下文下的分值
        private String timeWindowStart;
        private String timeWindowEnd;
    }

    /** 提交策略 */
    @Data
    @Builder
    public static class SolvePolicy {
        private boolean canSubmit;
        private String rejectReason;           // 不可提交的原因
        private String resultVisibility;       // full / cases / summary / submitted
        private Integer maxSubmissions;        // 提交次数限制（null=不限）
        private int usedSubmissions;           // 已提交次数
        private String contestRunKind;
        private boolean contestScoreEligible;
    }

    /** 用户在某题上的状态 */
    @Data
    @Builder
    public static class UserProblemState {
        /** 全局练习状态: none / tried / ac / partial */
        private String practiceStatus;
        /** 上下文内状态: none / tried / ac / submitted / locked / expired / not_started / hidden */
        private String contextStatus;
        /** 严格封榜期间存在封榜后提交，结果尚未公开。 */
        private boolean hasHiddenContextSubmission;
        private Integer bestScore;
        private String latestSubmissionId;
    }

    /** 代码草稿 */
    @Data
    @Builder
    public static class CodeDraft {
        private String language;
        private String code;
        private String savedAt;
    }

    /** 导航信息 */
    @Data
    @Builder
    public static class ProblemNavigation {
        private String prevProblemId;
        private String nextProblemId;
        private String listHref;       // 列表页跳转 URL（前端路由）
        private int total;             // 题库/活动内题目总数
        private int currentIndex;      // 当前题目在列表中的位置(0-based)
    }

    /** 讨论策略 */
    @Data
    @Builder
    public static class DiscussionPolicy {
        private boolean canDiscuss;
        private boolean canCreate;
    }

    /** 题解策略 */
    @Data
    @Builder
    public static class SolutionPolicy {
        private boolean canView;
        private boolean officialOnly;
    }
}
