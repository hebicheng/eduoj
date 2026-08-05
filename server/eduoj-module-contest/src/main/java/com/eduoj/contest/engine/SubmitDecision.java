package com.eduoj.contest.engine;

/**
 * 课程活动提交决策（docs/19 P1-2）。
 * <p>与 {@link CourseAccessDecision} 同理定义为顶层 record（见其注释）。</p>
 *
 * @param canSubmit   是否允许提交
 * @param rejectReason 拒绝原因（canSubmit=false 时给出用户可读文案）
 */
public record SubmitDecision(boolean canSubmit, String rejectReason) {

    public static SubmitDecision deny(String reason) {
        return new SubmitDecision(false, reason);
    }

    public static SubmitDecision allow() {
        return new SubmitDecision(true, null);
    }
}
