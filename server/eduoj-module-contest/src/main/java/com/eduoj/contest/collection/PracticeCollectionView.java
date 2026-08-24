package com.eduoj.contest.collection;

import com.eduoj.contest.practice.PracticeListItemView;
import lombok.Builder;
import lombok.Data;

import java.util.List;

/** 合集详情（docs/24）：合集壳信息 + 聚合统计 + 可见练习列表。 */
@Data
@Builder
public class PracticeCollectionView {

    private String id;
    private String name;
    private String brief;
    private String description;
    private String coverUrl;
    private String visibility;
    private String status;
    private Integer practiceCount;
    private Integer problemCount;
    private Integer participants;
    private Integer solved;
    private Integer total;
    private Boolean canManage;
    private Boolean favorited;
    private String ownerName;
    private String createdAt;
    /** 合集内当前用户可见的练习（卡片口径与练习列表一致；不可见练习不返回、不计入统计） */
    private List<PracticeListItemView> practices;
}
