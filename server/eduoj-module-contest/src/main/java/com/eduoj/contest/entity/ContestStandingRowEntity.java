package com.eduoj.contest.entity;

import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.baomidou.mybatisplus.extension.handlers.JacksonTypeHandler;
import lombok.Data;

import java.time.OffsetDateTime;
import java.util.Map;

@Data
@TableName(value = "contest_standing_rows", autoResultMap = true)
public class ContestStandingRowEntity {
    /** 复合主键之一；MP 单主键限制下仅标记 contestId，写操作用 Wrapper */
    @TableId
    private String contestId;
    private Long userId;
    private Boolean virtual;
    private Integer rankNo;
    private Integer solved;
    private Integer penalty;
    private Integer totalScore;
    private Long scoreTimeMs;

    @TableField(typeHandler = JacksonTypeHandler.class)
    private Map<String, Object> cellsJson;

    private OffsetDateTime updatedAt;
}
