package com.eduoj.infra.notification.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.OffsetDateTime;

/** 统一公告（scope: system/course/contest；公告本体在此，创建时向订阅者推送通知） */
@Data
@TableName("announcements")
public class AnnouncementEntity {
    @TableId(type = IdType.AUTO)
    private Long id;
    /** system | course | contest */
    private String scope;
    /** scope=course/contest 时的活动 id（V9 起为字符串：课程数字 id / 比赛 ct-xxx） */
    private String targetId;
    private String title;
    private String contentMd;
    private Boolean pinned;
    /** 隐藏（管理端可见，普通用户不可见） */
    private Boolean hidden;
    private Long authorId;
    private OffsetDateTime createdAt;
    private OffsetDateTime updatedAt;
}
