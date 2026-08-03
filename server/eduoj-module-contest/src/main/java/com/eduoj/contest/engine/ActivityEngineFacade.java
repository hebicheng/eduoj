package com.eduoj.contest.engine;

import com.eduoj.contest.dto.StandingView;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;

/**
 * 活动引擎门面：把比赛引擎的通用活动能力（生命周期/题单/统计/考试会话）
 * 以中立接口暴露给课程模块（作业/考试复用），比赛自身代码零改动。
 *
 * <p>实现为系统级委托（内部一律 canManageAll=true）：调用方（course 模块）
 * 必须先完成自己的权限/成员校验，Facade 不再重复判权。</p>
 *
 * <p>课程作业/考试对应的比赛记录均创建为 visibility=private（对外不可见），
 * 可见性/提交资格由 course 模块按课程成员判定（见 docs/16）。</p>
 */
public interface ActivityEngineFacade {

    /** 创建私有活动（作业/考试），返回活动 id（比赛字符串 id） */
    String createActivity(long creatorId, ActivitySpec spec);

    /** 发布活动（waiting → running 进入可做窗口） */
    void publish(long operatorId, String activityId);

    /** 归档活动 */
    void archive(long operatorId, String activityId);

    /** 活动题单 */
    List<ActivityProblemView> listProblems(String activityId);

    /** 从题库资产复制题目到活动 */
    void addProblemFromAsset(long operatorId, String activityId, int assetProblemId, String label);

    /** 活动内出题，返回新题 id（字符串题号） */
    String createContextProblem(long operatorId, String activityId, Map<String, Object> payload);

    /** 更新活动内题目 */
    void updateProblem(long operatorId, String activityId, String problemId, Map<String, Object> patch);

    /** 从活动移除题目 */
    void removeProblem(long operatorId, String activityId, String problemId);

    /** 活动成绩/榜单（含每用户完成度） */
    StandingView statistics(String activityId);

    /** 导出成绩 CSV */
    String exportCsv(String activityId);

    // ── 考试会话（作业类型勿调用；body 不含 clientInstanceId，不依赖 Servlet 环境） ──

    Map<String, Object> examEnter(long userId, String activityId);

    Map<String, Object> examHeartbeat(long userId, String activityId, Map<String, Object> body);

    Map<String, Object> examHandIn(long userId, String activityId, Map<String, Object> body);

    Map<String, Object> examEvents(long userId, String activityId, List<Map<String, Object>> events);

    Map<String, Object> examProctor(long userId, String activityId);

    /** 活动规格（创建时描述） */
    record ActivitySpec(String title, String description, boolean examMode,
                        OffsetDateTime startAt, OffsetDateTime endAt) {
    }

    /** 活动题单条目 */
    record ActivityProblemView(String label, String problemId, String title, Integer score) {
    }
}
