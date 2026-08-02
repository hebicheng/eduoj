package com.eduoj.contest.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.OffsetDateTime;

@Data
@TableName("contest_registrations")
public class ContestRegistrationEntity {

    @TableId(type = IdType.AUTO)
    private Long id;
    private String contestId;
    private Long userId;
    private Boolean virtual;
    private OffsetDateTime registeredAt;
    private OffsetDateTime virtualStartAt;
    private OffsetDateTime virtualEndAt;
}
