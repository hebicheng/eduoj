package com.eduoj.course.service;

import com.eduoj.common.event.SubmissionJudgedEvent;
import com.eduoj.contest.cache.ContestStandingCache;
import com.eduoj.contest.engine.ActivityEngineFacade;
import com.eduoj.course.entity.AssignmentEntity;
import com.eduoj.course.mapper.AssignmentMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Component;

/**
 * 课程作业/考试提交判完 → 活动榜单重算。
 * 提交落库 contextType=homework/exam、contextId=assignmentId（docs/14 约定）；
 * 榜单按活动（activityId）存储，此处做 assignmentId → activityId 归集后触发单用户重算。
 *
 * <p>P0-1 修复（docs/19）：事件路径无 HTTP 操作者（operatorId=0），Facade 已不设
 * requireOperator 断言；此处 catch 仍兜底 markDirty（活动榜单全量重放补偿凭据，
 * 与比赛监听器 T5/T6 双保险一致），并接入 standingTaskExecutor 专用有界池（T9）。
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class CourseSubmissionStandingListener {

    private final AssignmentMapper assignmentMapper;
    private final ActivityEngineFacade activityEngine;
    private final ContestStandingCache contestStandingCache;

    @Async("standingTaskExecutor")
    @EventListener
    public void onSubmissionJudged(SubmissionJudgedEvent event) {
        if (event == null) return;
        String contextType = event.contextType();
        if (!"homework".equalsIgnoreCase(contextType) && !"exam".equalsIgnoreCase(contextType)) return;
        // 管理员验题提交（admin_test）不进榜单（docs/20 修复：之前触发重算把管理员建行进榜）
        if ("admin_test".equals(event.contestRunKind())) return;
        String contextId = event.contextId();
        if (contextId == null || contextId.isBlank() || event.userId() == null) return;
        String activityId = null;
        try {
            AssignmentEntity assignment = assignmentMapper.selectById(Long.parseLong(contextId));
            if (assignment == null || assignment.getActivityId() == null || !contextType.equalsIgnoreCase(assignment.getType())) return;
            activityId = assignment.getActivityId();
            activityEngine.recomputeUserStanding(0L, activityId, contextId, event.userId());
        } catch (Exception ex) {
            // 任何失败路径都留下 dirty 标记（榜单按活动存储，sweepDirty 以 activityId 定位比赛全量重放），
            // 不静默丢弃；无法定位活动（assignment 查询失败）时仅记日志，全量重放无意义
            if (activityId != null) {
                contestStandingCache.markDirty(activityId);
            }
            log.warn("course standing listener failed contextId={} activityId={}: {}",
                    contextId, activityId, ex.getMessage());
        }
    }
}
