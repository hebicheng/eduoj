package com.eduoj.contest.entity;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.OffsetDateTime;

@Data
@TableName("contest_announcements")
public class ContestAnnouncementEntity {
    @TableId
    private String id;
    private String contestId;
    private Long authorId;
    private String title;
    private String contentMd;
    private Boolean pinned;
    private Boolean hidden;
    private OffsetDateTime createdAt;
    private OffsetDateTime updatedAt;
}
