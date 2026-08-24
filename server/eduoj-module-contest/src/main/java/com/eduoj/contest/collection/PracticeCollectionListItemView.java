package com.eduoj.contest.collection;

import lombok.Builder;
import lombok.Data;

/** 合集列表卡片（docs/24）：课程卡片风格 + 聚合统计 + 我的完成度。 */
@Data
@Builder
public class PracticeCollectionListItemView {

    private String id;
    private String name;
    private String brief;
    private String coverUrl;
    private String visibility;
    private String status;
    /** 合集内有效练习数（已删除练习不计入） */
    private Integer practiceCount;
    /** 题目数 = Σ 各练习题目数（与练习列表口径一致，只统计当前用户可见练习） */
    private Integer problemCount;
    /** 参与人次 = Σ 各练习 participants（聚合展示） */
    private Integer participants;
    /** 我的进度：已解/总题（游客或无可看练习为 null） */
    private Integer solved;
    private Integer total;
    /** 当前登录用户是否该合集管理者（创建者/超管） */
    private Boolean canManage;
    /** 当前登录用户是否已收藏该合集 */
    private Boolean favorited;
    private String ownerName;
    private String createdAt;
}
