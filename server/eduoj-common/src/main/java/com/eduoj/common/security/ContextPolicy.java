package com.eduoj.common.security;

import lombok.Builder;
import lombok.Data;

import java.time.OffsetDateTime;

/**
 * 上下文权限解析结果(接口总约定 §14.2)。
 *
 * <p>所有"在某个上下文中操作题目"的接口,统一经 {@link SubmissionContextResolver} 返回此对象。
 * 下游(controller/service)据此决定:是否可提交、结果可见性、提交次数限制。
 *
 * <p>设计要点:<ul>
 *   <li>{@code canSubmit=false} 时必须给出 {@code rejectReason}(可直接展示给用户)</li>
 *   <li>{@code judgeReportMode} 为活动级判题返回粒度,题目 {@code reportMode=inherit} 时回退它(docs/02 §4.4 三层裁决)</li>
 *   <li>{@code freezeHiddenAt} 为封榜隐藏门槛,提交时刻 ≥ 该时刻时服务端在所有输出点强制脱敏为"已提交"</li>
 *   <li>{@code maxSubmissions=null} 表示不限次数</li>
 * </ul>
 */
@Data
@Builder
public class ContextPolicy {

    /** 是否允许提交 */
    private boolean canSubmit;

    /** 不可提交的原因(canSubmit=false 时必填,可直接展示给用户) */
    private String rejectReason;

    /** 活动级判题返回粒度：realtime / batch；null=未配置（题目 reportMode=inherit 时回退系统默认 realtime）。 */
    private String judgeReportMode;

    /** 封榜隐藏门槛：该时刻（含）之后的提交只显示"已提交"；null=不隐藏。 */
    private String freezeHiddenAt;

    /** 当前用户是否可以管理该上下文；管理视图不受阶段性结果脱敏影响。 */
    private boolean canManageContext;

    /** 提交次数上限(null=不限) */
    private Integer maxSubmissions;

    /** 作业实际截止时间，兼容经比赛活动入口提交的补交记录。 */
    private OffsetDateTime homeworkDeadline;

    /**
     * 成绩归属消费者(决定 SubmissionFinalizedEvent 发给谁)。
     * leaderboard / homeworkMatrix / examProgress / null(public 练习无消费者)。
     */
    private String scoreConsumer;

    /** 比赛提交身份：official / virtual / admin_test；非比赛场景为空。 */
    private String contestRunKind;

    /** 是否计入比赛榜单和比赛题目统计；仅由服务端上下文赋值。 */
    private boolean contestScoreEligible;

    /** OI 比赛的题目计分口径：best_total / last_submission；非 OI 比赛为空。 */
    private String contestScoringMode;

    /** 是否开放当前上下文题目的题解与讨论；null 表示采用题目模块默认策略。 */
    private Boolean problemDiscussionEnabled;

    /** 比赛结束后是否允许查看他人提交代码（赛后互看代码开关，仅正式参赛者）。 */
    private boolean canViewCodeOthers;

    /** 时间窗(可选,null 表示无时间限制) */
    private TimeWindow timeWindow;

    /** 便捷工厂:可提交的 public 练习策略 */
    public static ContextPolicy allowFull() {
        return ContextPolicy.builder()
                .canSubmit(true)
                .scoreConsumer(null)
                .build();
    }

    /** 便捷工厂:拒绝(明确原因) */
    public static ContextPolicy reject(String reason) {
        return ContextPolicy.builder()
                .canSubmit(false)
                .rejectReason(reason)
                .build();
    }

    /** 便捷工厂:上下文未实现(501) */
    public static ContextPolicy notImplemented(String contextType) {
        return ContextPolicy.builder()
                .canSubmit(false)
                .rejectReason("上下文类型 '" + contextType + "' 尚未实现")
                .build();
    }

    /** 该提交的结果是否被封榜隐藏（封榜 hideOwnResult：提交时刻 ≥ freezeHiddenAt 时仅显示"已提交"）。 */
    public boolean isResultHiddenFor(String submittedAt) {
        if (canManageContext || freezeHiddenAt == null) {
            return false;
        }
        try {
            OffsetDateTime submitted = OffsetDateTime.parse(submittedAt);
            OffsetDateTime cutoff = OffsetDateTime.parse(freezeHiddenAt);
            return !submitted.isBefore(cutoff);
        } catch (Exception ignored) {
            // 与结果查询保持一致，无法判断提交时间时保留封榜遮罩。
            return true;
        }
    }

    @Data
    @Builder
    public static class TimeWindow {
        private String start;
        private String end;
    }
}
