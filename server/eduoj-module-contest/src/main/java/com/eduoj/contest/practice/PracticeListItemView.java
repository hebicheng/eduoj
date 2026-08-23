package com.eduoj.contest.practice;

import lombok.Builder;
import lombok.Data;

/** 练习列表卡片（docs/23 §6.2）：无时间倒计时心智，进度为卡片核心。 */
@Data
@Builder
public class PracticeListItemView {

    private String id;
    private String title;
    private String tagline;
    private DifficultyHint difficultyHint;
    private String visibility;
    private Boolean passwordRequired;
    private String status;
    private String startAt;
    private String endAt;
    private Integer participants;
    private Integer problemCount;
    private Boolean favorited;
    /** 当前用户进度：已通过/总数；匿名或未参与为 0/null */
    private Integer solved;
    private Integer total;
    /** 当前登录用户是否已参加该练习（游客为 null） */
    private Boolean joined;
    /** 当前登录用户是否该练习管理者（创建者/超管；管理员不加入，走验题） */
    private Boolean canManage;
    private String creatorName;
    private String createdAt;

    @Data
    @Builder
    public static class DifficultyHint {
        private Integer level;
        private String text;
    }
}
