package com.eduoj.contest.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.OffsetDateTime;

/** 比赛发气球确认状态表（V13__contest_balloon_deliveries.sql）。 */
@Data
@TableName("contest_balloon_deliveries")
public class ContestBalloonDeliveryEntity {

    @TableId(type = IdType.AUTO)
    private Long id;

    private String contestId;
    private Long userId;
    private String problemLabel;
    private Boolean confirmed;
    private Long confirmedBy;
    private OffsetDateTime confirmedAt;
    private OffsetDateTime createdAt;
}
