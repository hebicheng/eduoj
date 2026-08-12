package com.eduoj.contest.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.OffsetDateTime;

/** 比赛发气球确认状态表（已并入 V1__init_schema.sql 基线）。 */
@Data
@TableName("contest_balloon_deliveries")
public class ContestBalloonDeliveryEntity {

    @TableId(type = IdType.AUTO)
    private Long id;

    private String contestId;
    private Long userId;
    /** 题目 ID（稳定标识；改题号不影响发气球确认状态） */
    private Integer problemId;
    private Boolean confirmed;
    private Long confirmedBy;
    private OffsetDateTime confirmedAt;
    private OffsetDateTime createdAt;
}
