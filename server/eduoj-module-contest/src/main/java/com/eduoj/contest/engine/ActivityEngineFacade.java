package com.eduoj.contest.engine;

import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.contest.dto.StandingView;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;

/**
 * 活动引擎门面：把比赛引擎的通用活动能力（生命周期/题单/统计/考试会话）
 * 以中立接口暴露给课程模块（作业/考试复用），比赛自身代码零改动。
 *
 * <p>实现为系统级委托（内部以系统委托位调用比赛引擎）：调用方（course 模块）
 * 必须先完成自己的权限/成员校验（requireCourseManage/requireMember），Facade 不重复判权；
 * 但操作者身份（operatorId）必须为真实用户，Facade 落库/审计不再匿名。</p>
 *
 * <p>课程作业/考试对应的比赛记录创建为 visibility=public + origin='course'：
 * visibility 字段对课程活动无安全语义（课程门禁 = course_members 成员关系，见 docs/16）；
 * 访问控制由比赛 HTTP 端点按 origin 分流到课程侧判定（见 docs/18 T15）。</p>
 */
public interface ActivityEngineFacade {

    /** 创建课程活动（作业/考试），返回活动 id（比赛字符串 id） */
    String createActivity(long creatorId, ActivitySpec spec);

    /** 发布活动（waiting → running 进入可做窗口） */
    void publish(long operatorId, String activityId);

    /** 更新活动时间窗（作业/考试时间调整后同步，保证列表与详情状态一致） */
    void updateActivityWindow(long operatorId, String activityId, OffsetDateTime startAt, OffsetDateTime endAt);

    /** 手动封榜（课程考试；hideOwnResult 封榜强度、freezeAt 截断时间可选，行为与比赛封榜一致） */
    void freeze(long operatorId, String activityId, Boolean hideOwnResult, String freezeAt);

    /** 手动解封（行为与比赛解封一致） */
    void unfreeze(long operatorId, String activityId);

    /** 更新活动竞赛配置（封榜强度等；透传到比赛引擎 competitive） */
    void updateCompetitiveConfig(long operatorId, String activityId, Map<String, Object> competitive);

    /** 读回活动竞赛配置（编辑页回显；含封榜实时状态 frozen/active） */
    Map<String, Object> competitiveConfig(long operatorId, String activityId);

    /** 归档活动 */
    void archive(long operatorId, String activityId);

    /** 删除活动（级联清理题单/克隆题/注册/提交；running/archived 拒绝，语义同比赛删除） */
    void deleteActivity(long operatorId, String activityId);

    /** 活动题单（operatorId 为调用者真实用户，只读方法也透传，日志/审计不匿名） */
    List<ActivityProblemView> listProblems(long operatorId, String activityId);

    /** 从题库资产复制题目到活动 */
    void addProblemFromAsset(long operatorId, String activityId, int assetProblemId, String label);

    /** 活动内出题，返回新题 id（字符串题号） */
    String createContextProblem(long operatorId, String activityId, Map<String, Object> payload);

    /** 更新活动内题目 */
    void updateProblem(AuthPrincipal me, String activityId, String problemId, Map<String, Object> patch);

    /** 从活动移除题目 */
    void removeProblem(long operatorId, String activityId, String problemId);

    /** 活动成绩/榜单（含每用户完成度） */
    StandingView statistics(long operatorId, String activityId);

    /** 发布成绩前，确认正式提交已结算并从提交记录重建成绩。 */
    void prepareGrades(long operatorId, String activityId);

    /**
     * 作业/考试提交判完后的单用户榜单重算（course 模块事件监听调用）。
     * assignmentId 为提交的 contextId（submissions 落库为 homework/exam + assignmentId）。
     */
    void recomputeUserStanding(long operatorId, String activityId, String assignmentId, long userId);

    // ── 考试会话（作业类型勿调用；body 不含 clientInstanceId，不依赖 Servlet 环境） ──

    Map<String, Object> examEnter(long userId, String activityId);

    Map<String, Object> examHeartbeat(long userId, String activityId, Map<String, Object> body);

    Map<String, Object> examHandIn(long userId, String activityId, Map<String, Object> body);

    Map<String, Object> examEvents(long userId, String activityId, List<Map<String, Object>> events);

    Map<String, Object> examProctor(long userId, String activityId);

    /** 活动规格（创建时描述） */
    record ActivitySpec(String title, String description, boolean examMode,
                        OffsetDateTime startAt, OffsetDateTime endAt,
                        Boolean freezeHideOwnResult) {
    }

    /** 活动题单条目 */
    record ActivityProblemView(String label, String problemId, String title, Integer score, String practiceMode,
                               String aliasTitle, Boolean released) {
    }
}
