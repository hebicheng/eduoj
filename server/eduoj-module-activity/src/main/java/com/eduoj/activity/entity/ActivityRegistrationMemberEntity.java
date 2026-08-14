package com.eduoj.activity.entity;

import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableName;
import com.baomidou.mybatisplus.extension.handlers.JacksonTypeHandler;
import lombok.Data;

import java.util.Map;

@Data
@TableName(value = "activity_registration_members", autoResultMap = true)
public class ActivityRegistrationMemberEntity {

    private String id;
    private String registrationId;
    /** 0=队长 */
    private Integer idx;
    private String name;
    private String studentNo;
    private String phone;
    private String school;
    private String email;
    /** 扩展字段(对应 form_schema 自定义项) */
    @TableField(typeHandler = JacksonTypeHandler.class)
    private Map<String, Object> extra;
}
