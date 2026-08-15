package com.eduoj.activity.entity;

import com.baomidou.mybatisplus.annotation.FieldStrategy;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableName;
import com.baomidou.mybatisplus.extension.handlers.JacksonTypeHandler;
import lombok.Data;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;

@Data
@TableName(value = "activities", autoResultMap = true)
public class ActivityEntity {

    private String id;
    private String slug;
    private String title;
    private String tagline;
    private String description;
    /** 活动图/封面(COS url 或 key;v1 复用 course-cover 上传通道) */
    @TableField(updateStrategy = FieldStrategy.IGNORED)
    private String coverKey;
    /** 轮播大图(可选) */
    @TableField(updateStrategy = FieldStrategy.IGNORED)
    private String posterKey;
    private String category;
    private String visibility;
    private String password;
    /** individual | team */
    private String registrationMode;
    private Integer teamMin;
    private Integer teamMax;
    /** 名额上限,null=不限 */
    private Integer capacity;
    private Boolean requireApproval;
    /** 自定义报名表单字段定义(jsonb 数组,每个元素是一组字段定义,兼容性强关键) */
    @TableField(typeHandler = JacksonTypeHandler.class)
    private List<Map<String, Object>> formSchema;
    /** 队伍信息字段定义(jsonb 数组;组队模式下收集到整个队伍,整队填一次,区别于每位队员的字段) */
    @TableField(typeHandler = JacksonTypeHandler.class)
    private List<Map<String, Object>> teamFormSchema;
    private Boolean bannerEnabled;
    private Integer bannerWeight;
    /** draft | published | closed */
    private String status;
    private OffsetDateTime startAt;
    private OffsetDateTime endAt;
    private OffsetDateTime eventStartAt;
    private OffsetDateTime eventEndAt;
    private String location;
    private String organizer;
    private Long createdBy;
    private OffsetDateTime createdAt;
    private OffsetDateTime updatedAt;
}
