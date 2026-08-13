package com.eduoj.problem.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.eduoj.problem.entity.CommentEntity;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.List;

/** comments 表 mapper(V16): 题解/讨论共用评论 */
@Mapper
public interface CommentMapper extends BaseMapper<CommentEntity> {

    /** 顶层评论(直接挂在 discussion/solution 下) */
    @Select("""
            SELECT c.id, c.parent_type, c.parent_id, c.author_id, c.content_markdown, c.created_at,
                   COALESCE(NULLIF(u.real_name, ''), u.username) AS author_name,
                   u.avatar_text AS author_avatar_text, u.avatar_url AS author_avatar_url
            FROM comments c
            LEFT JOIN users u ON u.id = c.author_id
            WHERE c.parent_type = #{parentType} AND c.parent_id = #{parentId}
            ORDER BY c.created_at ASC
            LIMIT 100
            """)
    List<CommentEntity> selectByParentWithAuthor(@Param("parentType") String parentType, @Param("parentId") String parentId);

    /** 查整棵评论树:取顶层 + 所有以这些顶层为 parent 的回复(两层,扁平返回) */
    @Select("""
            WITH top AS (
                SELECT id FROM comments
                WHERE parent_type = #{parentType} AND parent_id = #{parentId}
            )
            SELECT c.id, c.parent_type, c.parent_id, c.author_id, c.content_markdown, c.created_at,
                   COALESCE(NULLIF(u.real_name, ''), u.username) AS author_name,
                   u.avatar_text AS author_avatar_text, u.avatar_url AS author_avatar_url
            FROM comments c
            LEFT JOIN users u ON u.id = c.author_id
            WHERE c.id IN (SELECT id FROM top)
               OR c.parent_id IN (SELECT id FROM top)
            ORDER BY c.created_at ASC
            LIMIT 200
            """)
    List<CommentEntity> selectThreadByParentWithAuthor(@Param("parentType") String parentType, @Param("parentId") String parentId);

    @Select("""
            SELECT c.id, c.parent_type, c.parent_id, c.author_id, c.content_markdown, c.created_at,
                   COALESCE(NULLIF(u.real_name, ''), u.username) AS author_name,
                   u.avatar_text AS author_avatar_text, u.avatar_url AS author_avatar_url
            FROM comments c
            LEFT JOIN users u ON u.id = c.author_id
            WHERE c.id = #{id}
            LIMIT 1
            """)
    CommentEntity selectByIdWithAuthor(@Param("id") String id);

    /** 删除单条评论(返回影响行数) */
    @org.apache.ibatis.annotations.Delete("DELETE FROM comments WHERE id = #{id}")
    int deleteById(@Param("id") String id);

    /** 级联删除讨论下所有评论 */
    @org.apache.ibatis.annotations.Delete("""
            WITH top AS (
                SELECT id FROM comments WHERE parent_type = 'discussions' AND parent_id = #{discussionId}
            )
            DELETE FROM comments
            WHERE id IN (SELECT id FROM top) OR parent_id IN (SELECT id FROM top)
            """)
    int deleteByDiscussionId(@Param("discussionId") String discussionId);
}
