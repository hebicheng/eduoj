package com.eduoj.course.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.OffsetDateTime;

/** assignments 表映射（作业/考试活动，type 区分 homework|exam，activity_id 引用活动引擎） */
@Data
@TableName("assignments")
public class AssignmentEntity {

    @TableId(type = IdType.AUTO)
    private Long id;

    private Long courseId;
    /** homework | exam */
    private String type;
    private String title;
    private String description;
    /** draft | published | closed | graded */
    private String status;
    /** 对学生隐藏（hidden=true 时学生端列表/详情不可见，管理端仍可见可操作） */
    private Boolean hidden;
    private OffsetDateTime startsAt;
    private OffsetDateTime endsAt;
    /** 引用比赛引擎活动 id（字符串，如 ct-xxx；阶段2 ActivityEngineFacade 打通后使用） */
    private String activityId;
    /** 截止后是否允许提交（逾期标记） */
    private Boolean allowLate;
    /** 提交次数上限（null 不限） */
    private Integer maxSubmissions;
    /** 截止提醒已发送时间（null=未提醒；定时任务去重标记） */
    private OffsetDateTime remindSentAt;
    private Long createdBy;
    private OffsetDateTime createdAt;
}
