package com.eduoj.problem.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.eduoj.problem.entity.DiscussionEntity;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.List;

/** discussions 表 mapper(V16, FR-P0222) */
@Mapper
public interface DiscussionMapper extends BaseMapper<DiscussionEntity> {

    /** 联 users 表拿作者名+头像,跨模块只读查询例外(同 UserProblemStateMapper 模式) */
    @Select("""
            SELECT d.id, d.problem_id, d.author_id, d.title, d.content_markdown, d.upvote_count, d.status, d.created_at, d.updated_at,
                   COALESCE(NULLIF(u.real_name, ''), u.username) AS author_name,
                   u.avatar_text AS author_avatar_text, u.avatar_url AS author_avatar_url
            FROM discussions d
            LEFT JOIN users u ON u.id = d.author_id
            WHERE d.problem_id = #{problemId}
            ORDER BY d.created_at DESC
            LIMIT 50
            """)
    List<DiscussionEntity> selectByProblemWithAuthor(@Param("problemId") Integer problemId);

    @Select("""
            SELECT d.id, d.problem_id, d.author_id, d.title, d.content_markdown, d.upvote_count, d.status, d.created_at, d.updated_at,
                   COALESCE(NULLIF(u.real_name, ''), u.username) AS author_name,
                   u.avatar_text AS author_avatar_text, u.avatar_url AS author_avatar_url
            FROM discussions d
            LEFT JOIN users u ON u.id = d.author_id
            WHERE d.id = #{id}
            LIMIT 1
            """)
    DiscussionEntity selectByIdWithAuthor(@Param("id") String id);

    /** 标记讨论状态 */
    @org.apache.ibatis.annotations.Update("UPDATE discussions SET status = #{status} WHERE id = #{id}")
    int updateStatus(@Param("id") String id, @Param("status") String status);

    /** 在某题下把所有讨论状态设为 'active'(采纳新讨论前清旧标记) */
    @org.apache.ibatis.annotations.Update("UPDATE discussions SET status = 'active' WHERE problem_id = #{problemId} AND status = 'adopted'")
    int clearAdoptedStatus(@Param("problemId") Integer problemId);

    /** 更新讨论(标题 + 内容) */
    @org.apache.ibatis.annotations.Update("""
            UPDATE discussions
            SET title = #{title}, content_markdown = #{content}, updated_at = now()
            WHERE id = #{id}
            """)
    int updateDiscussion(@Param("id") String id, @Param("title") String title, @Param("content") String content);
}
