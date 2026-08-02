package com.eduoj.problem.mapper;

import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/** discussion_votes 幂等表 mapper(V16): 讨论点赞 toggle */
@Mapper
public interface DiscussionVoteMapper {

    @Select("SELECT COUNT(*) > 0 FROM discussion_votes WHERE discussion_id = #{discussionId} AND user_id = #{userId}")
    boolean exists(@Param("userId") Long userId, @Param("discussionId") String discussionId);

    @Insert("INSERT INTO discussion_votes (discussion_id, user_id) VALUES (#{discussionId}, #{userId})")
    void insert(@Param("userId") Long userId, @Param("discussionId") String discussionId);

    @Delete("DELETE FROM discussion_votes WHERE discussion_id = #{discussionId} AND user_id = #{userId}")
    void delete(@Param("userId") Long userId, @Param("discussionId") String discussionId);

    /** 级联删除讨论下所有点赞 */
    @Delete("DELETE FROM discussion_votes WHERE discussion_id = #{discussionId}")
    void deleteByDiscussionId(@Param("discussionId") String discussionId);
}
