package com.eduoj.submission.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.OffsetDateTime;

/**
 * judge_tasks 表映射(02 §4.2)。
 * <p>
 * 判题任务持久化：提交/运行 入队即写一条 judge_tasks 记录，worker 消费时乐观锁更新 started_at / node_id。
 * judge_tasks 是"入队凭证"，提交记录本身在 submissions 表（或运行时上下文）。
 */
@Data
@TableName("judge_tasks")
public class JudgeTaskEntity {

    @TableId(type = IdType.INPUT)
    private String id;

    /** 关联的提交 ID（/run 等 run 场景为 null） */
    private String submissionId;

    /** 任务类型：submit 走提交判题，run 走控制台运行 */
    private String runKind;

    /** 优先级：0 考试/比赛 > 1 作业 > 2 练习 > 3 重判（仅 submit 生效，run 不区分） */
    private Integer priority;

    /** 测试数据版本：与 problem_testcase 命名对齐（不用 testdata） */
    private Integer testcaseVersion;
    /** V10 之前已经入队的任务只校验版本号。 */
    private String testcaseId;

    /** 重试计数 */
    private Integer attempts;

    /** 入队时间 */
    private OffsetDateTime enqueuedAt;

    /** 开始消费的时间（worker 乐观锁更新） */
    private OffsetDateTime startedAt;

    /** 消费节点标识（instance name / ip:port） */
    private String nodeId;
    private Long generation = 0L;
    private String leaseId;
}
