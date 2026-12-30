package com.eduoj.contest.entity;

import com.baomidou.mybatisplus.annotation.FieldStrategy;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.OffsetDateTime;

@Data
@TableName("contest_standing_meta")
public class ContestStandingMetaEntity {
    @TableId
    private String contestId;
    private Boolean frozen;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private OffsetDateTime freezeAt;
    private OffsetDateTime updatedAt;
    private String recomputeNote;
}
