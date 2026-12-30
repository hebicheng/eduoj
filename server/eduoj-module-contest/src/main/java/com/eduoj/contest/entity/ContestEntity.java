package com.eduoj.contest.entity;

import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableName;
import com.baomidou.mybatisplus.extension.handlers.JacksonTypeHandler;
import lombok.Data;

import java.time.OffsetDateTime;
import java.util.Map;

@Data
@TableName(value = "contests", autoResultMap = true)
public class ContestEntity {

    private String id;
    private String slug;
    private String title;
    private String description;
    private String tagline;
    private Integer difficultyLevel;
    private String difficultyText;
    private Long creatorId;

    @TableField("lifecycle_status")
    private String lifecycleStatus;

    private String format;
    private String visibility;
    private String password;
    private OffsetDateTime startAt;
    private OffsetDateTime endAt;
    // v2 移除: requireRegistration / registrationOpenAt / allowLateJoin (DB 列已 drop,参见 V2__contest_v2_simplify.sql)
    private Boolean allowVirtual;
    private Boolean rated;
    @TableField("exam_mode")
    private Boolean examMode;
    /** 来源标记：'course' = 课程作业/考试创建的私有活动（列表/日历过滤，不出现在比赛列表）；普通比赛为 null */
    private String origin;
    // 报名事务独立维护人数，编辑活动不能回写旧快照。
    @TableField(updateStrategy = com.baomidou.mybatisplus.annotation.FieldStrategy.NEVER)
    private Integer participants;
    private Boolean frozen;
    /** 置顶到比赛列表 Hero（管理端手动设置，任意状态可置顶） */
    private Boolean pinned;

    @TableField(typeHandler = JacksonTypeHandler.class)
    private Map<String, Object> competitiveConfig;

    private OffsetDateTime createdAt;
    private OffsetDateTime updatedAt;
}
