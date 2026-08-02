package com.eduoj.submission.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

/**
 * testcase_results 表映射（02 §4.1：逐测试点明细，SSE 逐帧 upsert，SubmissionEventSource catchup 回查用）。
 */
@Data
@TableName("testcase_results")
public class TestcaseResultEntity {

    @TableId(type = IdType.INPUT)
    private Long id;

    private String submissionId;

    /** 测试点序号（1-based） */
    private Integer testCaseIndex;

    private String verdict;

    private Integer score;

    private Integer timeMs;

    private Integer memoryKb;

    private String input;

    private String expectedOutput;

    private String userOutput;
}
