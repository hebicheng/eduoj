package com.eduoj.contest.collection;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.OffsetDateTime;

/** practice_collection_items 表映射（合集内练习条目，docs/24：软引用 contests.id，练习可属多合集） */
@Data
@TableName("practice_collection_items")
public class PracticeCollectionItemEntity {

    @TableId(type = IdType.AUTO)
    private Long id;

    private Long collectionId;
    /** 引用 contests.id（origin='practice' 的练习；无外键，练习删除后条目软悬挂由查询过滤） */
    private String practiceId;
    /** 合集内编排顺序（管理端拖拽排序写入） */
    private Integer sortOrder;
    private OffsetDateTime createdAt;
}
