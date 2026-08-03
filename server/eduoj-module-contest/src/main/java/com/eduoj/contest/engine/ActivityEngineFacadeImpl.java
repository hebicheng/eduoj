package com.eduoj.contest.engine;

import com.eduoj.contest.dto.ContestProblemListItemView;
import com.eduoj.contest.dto.ContestView;
import com.eduoj.contest.dto.StandingView;
import com.eduoj.contest.service.ContestExamService;
import com.eduoj.contest.service.ContestService;
import com.eduoj.contest.service.ContestStandingService;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * ActivityEngineFacade 系统级实现：委托比赛引擎，内部一律 canManageAll=true。
 * 调用方（course 模块）负责自己的权限/成员校验；比赛自身代码零改动。
 */
@Service
@RequiredArgsConstructor
public class ActivityEngineFacadeImpl implements ActivityEngineFacade {

    private final ContestService contestService;
    private final ContestExamService examService;
    private final ContestStandingService standingService;

    @Override
    public String createActivity(long creatorId, ActivitySpec spec) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("title", spec.title());
        payload.put("description", spec.description() == null ? "" : spec.description());
        payload.put("visibility", "public");   // 内容读按比赛公开逻辑打通；成员门禁/可见性由课程模块控制
        payload.put("origin", "course");      // 标记课程活动：比赛列表/日历过滤，不出现在比赛页
        payload.put("format", "OI");          // 作业/考试按得分制（部分分）
        payload.put("allowVirtual", false);    // 课程活动无虚拟参赛
        payload.put("rated", false);           // 作业/考试不计 Rating（docs/16）
        // 时间窗不在创建时设置：考试需先处于 waiting 才能开启 examMode（比赛引擎约束），
        // 因此先创建（无时间窗）→ 开考试模式 → 再补时间窗
        ContestView created = contestService.create(creatorId, true, payload);
        if (spec.examMode()) {
            // 同批先关虚拟赛/Rating 再开考试模式（applyEditableFields 按序：allowVirtual → examMode 检查）
            Map<String, Object> examPatch = new LinkedHashMap<>();
            examPatch.put("allowVirtual", false);
            examPatch.put("rated", false);
            examPatch.put("examMode", true);
            contestService.update(creatorId, true, created.getId(), examPatch);
        }
        if (spec.startAt() != null || spec.endAt() != null) {
            Map<String, Object> window = new LinkedHashMap<>();
            if (spec.startAt() != null) window.put("startAt", spec.startAt().toString());
            if (spec.endAt() != null) window.put("endAt", spec.endAt().toString());
            contestService.update(creatorId, true, created.getId(), window);
        }
        return created.getId();
    }

    @Override
    public void publish(long operatorId, String activityId) {
        contestService.publish(operatorId, true, activityId);
    }

    @Override
    public void archive(long operatorId, String activityId) {
        contestService.archive(operatorId, true, activityId);
    }

    @Override
    public List<ActivityProblemView> listProblems(String activityId) {
        return contestService.listProblems(0L, true, activityId).stream()
                .map(p -> new ActivityProblemView(p.getLabel(), p.getProblemId(), p.getAliasTitle(), p.getScore()))
                .toList();
    }

    @Override
    public void addProblemFromAsset(long operatorId, String activityId, int assetProblemId, String label) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("assetProblemId", assetProblemId);
        if (label != null && !label.isBlank()) body.put("label", label);
        contestService.importFromAsset(operatorId, true, activityId, body);
    }

    @Override
    public String createContextProblem(long operatorId, String activityId, Map<String, Object> payload) {
        ContestView view = contestService.createContestProblem(operatorId, true, activityId, payload);
        // createContestProblem 返回整个比赛视图；活动内新题 id 从视图题单末位取
        List<ContestView.ContestProblemRefView> refs = view.getProblems();
        if (refs == null || refs.isEmpty()) {
            throw new IllegalStateException("活动内出题后未返回题单");
        }
        return refs.get(refs.size() - 1).getProblemId();
    }

    @Override
    public void updateProblem(long operatorId, String activityId, String problemId, Map<String, Object> patch) {
        contestService.updateContestProblem(operatorId, true, activityId, Integer.parseInt(problemId), patch);
    }

    @Override
    public void removeProblem(long operatorId, String activityId, String problemId) {
        contestService.removeContestProblem(operatorId, true, activityId, Integer.parseInt(problemId));
    }

    @Override
    public StandingView statistics(String activityId) {
        return standingService.getStandings(0L, true, activityId, false);
    }

    @Override
    public String exportCsv(String activityId) {
        return standingService.exportCsv(0L, true, activityId, false);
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
