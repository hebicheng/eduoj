package com.eduoj.contest.engine;

import com.eduoj.common.util.ProblemIds;
import com.eduoj.contest.dto.ContestProblemListItemView;
import com.eduoj.contest.dto.ContestView;
import com.eduoj.contest.dto.StandingView;
import com.eduoj.contest.service.ContestExamService;
import com.eduoj.contest.service.ContestService;
import com.eduoj.contest.service.ContestStandingService;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * ActivityEngineFacade 系统级实现：委托比赛引擎，内部以系统委托位调用。
 * 调用方（course 模块）负责自己的权限/成员校验（requireCourseManage/requireMember）；
 * 比赛自身代码零改动。操作者身份（operatorId）透传真实用户，审计不匿名（docs/18 T16）。
 */
@Service
@RequiredArgsConstructor
public class ActivityEngineFacadeImpl implements ActivityEngineFacade {

    /** 系统委托位：Facade 以"能管理所有比赛"的委托身份调用比赛引擎（课程侧已前置鉴权，见类注释） */
    private static final boolean SYSTEM_DELEGATED = true;

    private final ContestService contestService;
    private final ContestExamService examService;
    private final ContestStandingService standingService;

    /** 操作者必须是真实用户（>0）：Facade 落库/审计不再匿名（docs/18 T16） */
    private static void requireOperator(long operatorId) {
        if (operatorId <= 0) {
            throw new IllegalArgumentException("Facade 操作者身份无效: operatorId=" + operatorId);
        }
    }

    @Override
    public String createActivity(long creatorId, ActivitySpec spec) {
        requireOperator(creatorId);
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("title", spec.title());
        payload.put("description", spec.description() == null ? "" : spec.description());
        payload.put("visibility", "public");   // 课程门禁=course_members（加课码），非比赛 visibility；接口层按 origin 分流（docs/18 T15）
        payload.put("origin", "course");      // 标记课程活动：比赛列表/日历过滤，不出现在比赛页
        payload.put("format", "OI");          // 作业/考试按得分制（部分分）
        payload.put("allowVirtual", false);    // 课程活动无虚拟参赛
        payload.put("rated", false);           // 作业/考试不计 Rating（docs/16）
        // 时间窗不在创建时设置：考试需先处于 waiting 才能开启 examMode（比赛引擎约束），
        // 因此先创建（无时间窗）→ 开考试模式 → 再补时间窗
        ContestView created = contestService.create(creatorId, SYSTEM_DELEGATED, payload);
        if (spec.examMode()) {
            // 同批先关虚拟赛/Rating 再开考试模式（applyEditableFields 按序：allowVirtual → examMode 检查）
            Map<String, Object> examPatch = new LinkedHashMap<>();
            examPatch.put("allowVirtual", false);
            examPatch.put("rated", false);
            examPatch.put("examMode", true);
            contestService.update(creatorId, SYSTEM_DELEGATED, created.getId(), examPatch);
        }
        if (spec.startAt() != null || spec.endAt() != null) {
            Map<String, Object> window = new LinkedHashMap<>();
            if (spec.startAt() != null) window.put("startAt", spec.startAt().toString());
            if (spec.endAt() != null) window.put("endAt", spec.endAt().toString());
            contestService.update(creatorId, SYSTEM_DELEGATED, created.getId(), window);
        }
        // 封榜强度默认值（创建时透传 hideOwnResult；enabled/freezeMinutes 不设置 = 无自动封榜）
        if (spec.freezeHideOwnResult() != null) {
            Map<String, Object> freeze = new LinkedHashMap<>();
            freeze.put("hideOwnResult", spec.freezeHideOwnResult());
            Map<String, Object> competitive = new LinkedHashMap<>();
            competitive.put("freeze", freeze);
            contestService.update(creatorId, SYSTEM_DELEGATED, created.getId(), Map.of("competitive", competitive));
        }
        return created.getId();
    }

    @Override
    public void freeze(long operatorId, String activityId, Boolean hideOwnResult, String freezeAt) {
        requireOperator(operatorId);
        contestService.freeze(operatorId, SYSTEM_DELEGATED, activityId, true, hideOwnResult, freezeAt);
    }

    @Override
    public void unfreeze(long operatorId, String activityId) {
        requireOperator(operatorId);
        contestService.freeze(operatorId, SYSTEM_DELEGATED, activityId, false, null, null);
    }

    @Override
    public void updateCompetitiveConfig(long operatorId, String activityId, Map<String, Object> competitive) {
        requireOperator(operatorId);
        if (competitive == null || competitive.isEmpty()) return;
        contestService.update(operatorId, SYSTEM_DELEGATED, activityId, Map.of("competitive", competitive));
    }

    @Override
    public Map<String, Object> competitiveConfig(long operatorId, String activityId) {
        requireOperator(operatorId);
        ContestView view = contestService.getManage(operatorId, SYSTEM_DELEGATED, activityId);
        return view == null ? Map.of() : (view.getCompetitive() == null ? Map.of() : view.getCompetitive());
    }

    @Override
    public void publish(long operatorId, String activityId) {
        requireOperator(operatorId);
        contestService.publish(operatorId, SYSTEM_DELEGATED, activityId);
    }

    @Override
    public void updateActivityWindow(long operatorId, String activityId, OffsetDateTime startAt, OffsetDateTime endAt) {
        requireOperator(operatorId);
        Map<String, Object> window = new LinkedHashMap<>();
        if (startAt != null) window.put("startAt", startAt.toString());
        if (endAt != null) window.put("endAt", endAt.toString());
        if (!window.isEmpty()) {
            contestService.update(operatorId, SYSTEM_DELEGATED, activityId, window);
        }
    }

    @Override
    public void archive(long operatorId, String activityId) {
        requireOperator(operatorId);
        contestService.archive(operatorId, SYSTEM_DELEGATED, activityId);
    }

    @Override
    public void deleteActivity(long operatorId, String activityId) {
        requireOperator(operatorId);
        contestService.delete(operatorId, SYSTEM_DELEGATED, activityId);
    }

    @Override
    public List<ActivityProblemView> listProblems(long operatorId, String activityId) {
        requireOperator(operatorId);
        // title 优先用别名（教师可自定义），未设置时回退原题标题——否则课程作业题单 title 恒为 null
        return contestService.listProblems(operatorId, SYSTEM_DELEGATED, activityId).stream()
                .map(p -> new ActivityProblemView(p.getLabel(), p.getProblemId(),
                        p.getAliasTitle() != null ? p.getAliasTitle() : p.getProblemTitle(),
                        p.getScore(), p.getProblemPracticeMode(),
                        p.getAliasTitle(), p.getReleased()))
                .toList();
    }

    @Override
    public void addProblemFromAsset(long operatorId, String activityId, int assetProblemId, String label) {
        requireOperator(operatorId);
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("assetProblemId", assetProblemId);
        if (label != null && !label.isBlank()) body.put("label", label);
        contestService.importFromAsset(operatorId, SYSTEM_DELEGATED, activityId, body);
    }

    @Override
    public String createContextProblem(long operatorId, String activityId, Map<String, Object> payload) {
        requireOperator(operatorId);
        ContestView view = contestService.createContestProblem(operatorId, SYSTEM_DELEGATED, activityId, payload);
        // createContestProblem 返回整个比赛视图；活动内新题 id 从视图题单末位取
        List<ContestView.ContestProblemRefView> refs = view.getProblems();
        if (refs == null || refs.isEmpty()) {
            throw new IllegalStateException("活动内出题后未返回题单");
        }
        return refs.get(refs.size() - 1).getProblemId();
    }

    @Override
    public void updateProblem(long operatorId, String activityId, String problemId, Map<String, Object> patch) {
        requireOperator(operatorId);
        // T16: 前端题号可能是 "P1181" 或 "1181"（listProblems/createContextProblem 返回 P 前缀），
        // 统一经 ProblemIds.require 解析，修复 parseInt("P1181") 必现 500
        contestService.updateContestProblem(operatorId, SYSTEM_DELEGATED, activityId,
                ProblemIds.require(problemId), patch);
    }

    @Override
    public void removeProblem(long operatorId, String activityId, String problemId) {
        requireOperator(operatorId);
        contestService.removeContestProblem(operatorId, SYSTEM_DELEGATED, activityId,
                ProblemIds.require(problemId));
    }

    @Override
    public StandingView statistics(long operatorId, String activityId) {
        requireOperator(operatorId);
        return standingService.getStandings(operatorId, SYSTEM_DELEGATED, activityId, false);
    }

    @Override
    public void recomputeUserStanding(long operatorId, String activityId, String assignmentId, long userId) {
        // 事件驱动路径（CourseSubmissionStandingListener 判题回调）无 HTTP 操作者：operatorId 恒为 0，
        // 不做 requireOperator 断言（P0-1 回归修复，docs/19）。operatorId 仅为接口占位，此处不使用。
        standingService.recomputeUserForCourseActivity(activityId, assignmentId, userId);
    }

    @Override
    public String exportCsv(long operatorId, String activityId) {
        requireOperator(operatorId);
        return standingService.exportCsv(operatorId, SYSTEM_DELEGATED, activityId, false);
    }

    @Override
    public Map<String, Object> examEnter(long userId, String activityId) {
        // 先进入比赛（public 活动直接进，创建 official registration），再进入考试
        contestService.enter(userId, false, activityId, null);
        // body 不含 clientInstanceId → observeClient 提前返回，不依赖 Servlet 环境
        return examService.enter(userId, false, activityId, Map.of(), null);
    }

    @Override
    public Map<String, Object> examHeartbeat(long userId, String activityId, Map<String, Object> body) {
        return examService.heartbeat(userId, false, activityId, body == null ? Map.of() : body, null);
    }

    @Override
    public Map<String, Object> examHandIn(long userId, String activityId, Map<String, Object> body) {
        return examService.handIn(userId, false, activityId, body == null ? Map.of() : body, null);
    }

    @Override
    public Map<String, Object> examEvents(long userId, String activityId, List<Map<String, Object>> events) {
        return examService.recordEvents(userId, false, activityId, Map.of("events", events), null);
    }

    @Override
    public Map<String, Object> examProctor(long userId, String activityId) {
        return examService.proctor(userId, false, activityId);
    }

}
