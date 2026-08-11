package com.eduoj.submission.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.baomidou.mybatisplus.extension.handlers.JacksonTypeHandler;
import lombok.Data;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;

/** submissions 表映射(02 §4.1) */
@Data
@TableName(value = "submissions", autoResultMap = true)
public class SubmissionEntity {

    @TableId(type = IdType.INPUT)
    private String id;

    private Long userId;
    /** 题目业务 ID(整数,不带 P 前缀). FK → problems.id. */
    private Integer problemId;
    private String contextType;
    private String contextId;
    private String language;
    private String code;
    private Integer codeLength;
    private String answer;
    private String verdict;
    private Integer score;
    private Integer timeMs;
    private Integer memoryKb;
    private String judgeStatus;
    private String compileOutput;
    private Integer testcaseVersion;
    private String judgeNodeId;
    private String rejudgedFrom;
    private String rejudgeRunKind;  // submit / rejudge
    private String contestRunKind;
    private Boolean contestScoreEligible;
    /** 逐测试点判题结果 [{tcIndex, verdict, score, timeMs, memoryKb, isSample, input?, expectedOutput?, actualOutput?}] */
    @TableField(typeHandler = JacksonTypeHandler.class)
    private List<Map<String, Object>> testcaseResults;
    private String ip;
    /** 作业逾期提交标记（截止后提交= true；考试/其他恒 false） */
    private Boolean late;
    private OffsetDateTime submittedAt;
    private OffsetDateTime judgedAt;
}
