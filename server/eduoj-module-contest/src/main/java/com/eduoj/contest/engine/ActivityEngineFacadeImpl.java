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
        payload.put("visibility", "private"); // 对外不可见，可见性由课程模块控制
        payload.put("format", "OI");          // 作业/考试按得分制（部分分）
        if (spec.startAt() != null) payload.put("startAt", spec.startAt().toString());
        if (spec.endAt() != null) payload.put("endAt", spec.endAt().toString());
        ContestView created = contestService.create(creatorId, true, payload);
        if (spec.examMode()) {
            // 考试模式需在创建后开启（比赛引擎对 examMode 有配置约束）
            contestService.update(creatorId, true, created.getId(), Map.of("examMode", true));
        }
        return created.getId();
    }

    @Override
    public void publish(String activityId) {
        contestService.publish(0L, true, activityId);
    }

    @Override
    public void archive(String activityId) {
        contestService.archive(0L, true, activityId);
    }

    @Override
    public List<ActivityProblemView> listProblems(String activityId) {
        return contestService.listProblems(0L, true, activityId).stream()
                .map(p -> new ActivityProblemView(p.getLabel(), p.getProblemId(), p.getAliasTitle()))
                .toList();
    }

    @Override
    public void addProblemFromAsset(String activityId, int assetProblemId, String label) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("assetProblemId", assetProblemId);
        if (label != null && !label.isBlank()) body.put("label", label);
        contestService.importFromAsset(0L, true, activityId, body);
    }

    @Override
    public String createContextProblem(String activityId, Map<String, Object> payload) {
        ContestView view = contestService.createContestProblem(0L, true, activityId, payload);
        // createContestProblem 返回整个比赛视图；活动内新题 id 从视图题单末位取
        List<ContestView.ContestProblemRefView> refs = view.getProblems();
        if (refs == null || refs.isEmpty()) {
            throw new IllegalStateException("活动内出题后未返回题单");
        }
        return refs.get(refs.size() - 1).getProblemId();
    }

    @Override
    public void updateProblem(String activityId, String problemId, Map<String, Object> patch) {
        contestService.updateContestProblem(0L, true, activityId, Integer.parseInt(problemId), patch);
    }

    @Override
    public void removeProblem(String activityId, String problemId) {
        contestService.removeContestProblem(0L, true, activityId, Integer.parseInt(problemId));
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
        // body 不含 clientInstanceId → observeClient 提前返回，不依赖 Servlet 环境
        return examService.enter(userId, true, activityId, Map.of(), null);
    }

    @Override
    public Map<String, Object> examHeartbeat(long userId, String activityId, Map<String, Object> body) {
        return examService.heartbeat(userId, true, activityId, body == null ? Map.of() : body, null);
    }

    @Override
    public Map<String, Object> examHandIn(long userId, String activityId, Map<String, Object> body) {
        return examService.handIn(userId, true, activityId, body == null ? Map.of() : body, null);
    }

    @Override
    public Map<String, Object> examEvents(long userId, String activityId, List<Map<String, Object>> events) {
        return examService.recordEvents(userId, true, activityId, Map.of("events", events), null);
    }

    @Override
    public Map<String, Object> examProctor(long userId, String activityId) {
        return examService.proctor(userId, true, activityId);
    }

}
