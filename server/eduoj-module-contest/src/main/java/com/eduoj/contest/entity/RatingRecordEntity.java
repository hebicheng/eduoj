package com.eduoj.contest.entity;

import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.OffsetDateTime;

@Data
@TableName("rating_records")
public class RatingRecordEntity {
    @TableId
    private String id;
    private Long userId;
    private String contestId;
    @TableField("rating_before")
    private Integer ratingBefore;
    @TableField("rating_after")
    private Integer ratingAfter;
    private Integer delta;
    @TableField("rank_in_contest")
    private Integer rankInContest;
    private OffsetDateTime settledAt;
}
