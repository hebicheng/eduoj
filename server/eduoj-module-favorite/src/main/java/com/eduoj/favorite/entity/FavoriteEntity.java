package com.eduoj.favorite.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.OffsetDateTime;

/** 用户收藏（题目/课程/比赛 通用表） */
@Data
@TableName("user_favorites")
public class FavoriteEntity {

    @TableId(type = IdType.AUTO)
    private Long id;
    private Long userId;
    /** problem | course | contest */
    private String targetType;
    private String targetId;
    private OffsetDateTime createdAt;
}
