package com.eduoj.user.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.baomidou.mybatisplus.extension.handlers.JacksonTypeHandler;
import lombok.Data;

import java.time.OffsetDateTime;
import java.util.List;

/** users 表映射(05 §3.1) */
@Data
@TableName(value = "users", autoResultMap = true)
public class UserEntity {

    @TableId(type = IdType.AUTO)
    private Long id;

    private String username;
    private String handle;
    private String realName;
    private String avatarText;
    private String email;
    private String studentNo;
    private String className;
    private String department;

    @TableField(typeHandler = JacksonTypeHandler.class)
    private List<String> roles;

    @TableField(typeHandler = JacksonTypeHandler.class)
    private List<String> extraGrants;

    /** pending / inactive / active / locked / disabled */
    private String status;

    private String passwordHash;
    private Integer rating;
    private Integer solved;
    private Integer submissions;
    private Boolean twoFactorEnabled;
    private String twoFactorSecret;
    private String disabledReason;
    private OffsetDateTime registeredAt;
    private OffsetDateTime lastLoginAt;
    private OffsetDateTime updatedAt;
}
