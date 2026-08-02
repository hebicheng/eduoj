package com.eduoj.problem.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.baomidou.mybatisplus.extension.handlers.JacksonTypeHandler;
import lombok.Data;

import java.time.OffsetDateTime;
import java.util.List;

/** problems 表映射(01 §4.1) */
@Data
@TableName(value = "problems", autoResultMap = true)
public class ProblemEntity {

    /** 题目业务 ID(整数自增种子,不带 P 前缀). 前端显示时拼接 "P" + id. PostgreSQL identity 列 + MyBatis-Plus IdType.AUTO,insert 后 DB 回填实体 id. */
    @TableId(type = IdType.AUTO)
    private Integer id;

    /** 题号/排序键(字符串):公共题库=""(按 id 排序);比赛/作业/考试填 A/B/C/D 或 1/2/3. */
    private String displayIndex;
    private String title;
    private String type;
    private String difficulty;
    /** asset=题库资产题；context=活动独立题。 */
    private String kind;
    /** 归属域：teacher/admin。 */
    private String ownerType;
    /** 归属用户 ID。 */
    private Long ownerId;
    /** 仅 kind=asset 使用：personal/public。 */
    private String assetScope;
    private String status;
    /** 公开审批状态：none/pending/approved/rejected。 */
    private String reviewStatus;
    private String visibility;
    private Long creatorId;
    private String courseId;
    /** 来源溯源：题库题/活动题复制时记录原题 ID。 */
    private Integer originProblemId;
    /** 仅 kind=context 使用：contest/homework/exam/course。 */
    private String sourceContextType;
    /** 仅 kind=context 使用：所属活动 ID。 */
    private String sourceContextId;

    @TableField(typeHandler = JacksonTypeHandler.class)
    private List<String> tags;

    private String knowledgeTag;
    private String source;
    private String practiceMode;

    private String statement;
    private String inputDescription;
    private String outputDescription;
    private String sampleInput;
    private String sampleOutput;

    /** 多组样例（01 §4.2）。[{input, output, explanation?}]。与旧字段并存，新接口优先用这个 */
    @TableField(typeHandler = JacksonTypeHandler.class)
    private java.util.List<java.util.Map<String, Object>> samples;

    /** 数据范围 / 约束提示（可选），如 "2 ≤ n ≤ 10⁴" */
    private String constraints;
    private Integer timeLimitMs;
    private Integer memoryLimitMb;
    private Integer testcaseVersion;

    @TableField(typeHandler = JacksonTypeHandler.class)
    private java.util.Map<String, Object> judgeConfig;

    /** 分级提示 [{title, body}] — 从 judgeConfig 迁出的独立列 */
    @TableField(typeHandler = JacksonTypeHandler.class)
    private java.util.List<java.util.Map<String, Object>> hints;

    private Integer blankScore;                     // 填空题满分（仅 type='blank' 使用，默认 100）
    private Integer submissionCount;
    private Integer acceptedCount;
    private Integer referenceCount;
    private Integer rejudgeVersion;     // 全量重判次数(每次全量重判 +1)

    /** 绑定的 testcase ID（V4，两步走：先上传拿 ID → 再绑定题目）。null=未绑定 */
    private String testcaseId;

    private OffsetDateTime createdAt;
    private OffsetDateTime updatedAt;
}
