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
 *   <li>{@code resultVisibility} 由上下文策略决定,服务端在所有输出点强制过滤</li>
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

    /**
     * 结果可见性(服务端强制,不只前端隐藏)。
     * full / cases / summary / submitted —— 含义见接口总约定 §14.3。
     */
    private String resultVisibility;

    /** 封榜等阶段性策略在此时刻（含）之后覆盖基础结果可见性。 */
    private String resultVisibilityAfterAt;

    /** 阶段性覆盖后的结果可见性；为空则始终使用 resultVisibility。 */
    private String resultVisibilityAfter;

    /** 当前用户是否可以管理该上下文；管理视图不受阶段性结果脱敏影响。 */
    private boolean canManageContext;

    /** 提交次数上限(null=不限) */
    private Integer maxSubmissions;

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
                .resultVisibility("full")
                .scoreConsumer(null)
                .build();
    }

    /** 便捷工厂:拒绝(明确原因) */
    public static ContextPolicy reject(String reason) {
        return ContextPolicy.builder()
                .canSubmit(false)
                .rejectReason(reason)
                .resultVisibility("full")
                .build();
    }

    /** 便捷工厂:上下文未实现(501) */
    public static ContextPolicy notImplemented(String contextType) {
        return ContextPolicy.builder()
                .canSubmit(false)
                .rejectReason("上下文类型 '" + contextType + "' 尚未实现")
                .resultVisibility("full")
                .build();
    }

    /** 根据提交发生时刻解析最终结果可见性。 */
    public String resultVisibilityFor(String submittedAt) {
        if (canManageContext || resultVisibilityAfter == null || resultVisibilityAfterAt == null || submittedAt == null) {
            return resultVisibility;
        }
        try {
            OffsetDateTime submitted = OffsetDateTime.parse(submittedAt);
            OffsetDateTime cutoff = OffsetDateTime.parse(resultVisibilityAfterAt);
            if (!submitted.isBefore(cutoff)) return resultVisibilityAfter;
        } catch (Exception ignored) {
            // 保守回退基础可见性；提交详情读取失败不能误伤历史结果。
        }
        return resultVisibility;
    }

    @Data
    @Builder
    public static class TimeWindow {
        private String start;
        private String end;
    }
}
