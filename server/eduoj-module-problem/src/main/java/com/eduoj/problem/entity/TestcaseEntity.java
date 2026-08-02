package com.eduoj.problem.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.baomidou.mybatisplus.extension.handlers.JacksonTypeHandler;
import lombok.Data;

import java.time.OffsetDateTime;
import java.util.Map;

/** problem_testcase 表映射（01 §4.3，V4）。 */
@Data
@TableName(value = "problem_testcase", autoResultMap = true)
public class TestcaseEntity {

    @TableId(type = IdType.INPUT)          // 业务ID "TC-yyyymmdd-<rand>"，手动指定
    private String id;

    private Long uploadedBy;
    private Integer caseCount;
    private Long totalBytes;

    @TableField(typeHandler = JacksonTypeHandler.class)
    private Map<String, Object> mateJson;

    private Integer boundProblemId;
    /** 已同步到判题机的时间；null=仅在本地，待同步 */
    private OffsetDateTime syncedAt;
    private OffsetDateTime uploadedAt;
}
