package com.eduoj.contest.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.eduoj.contest.entity.RatingRecordEntity;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

@Mapper
public interface RatingRecordMapper extends BaseMapper<RatingRecordEntity> {

    /**
     * 幂等插入：依赖 (contest_id, user_id) 唯一约束（V35 迁移）。
     * 返回 1 表示本次插入成功；返回 0 表示已存在（并发重复结算时跳过）。
     */
    @Insert("INSERT INTO rating_records (id, user_id, contest_id, rating_before, rating_after, delta, rank_in_contest, settled_at) "
            + "VALUES (#{rec.id}, #{rec.userId}, #{rec.contestId}, #{rec.ratingBefore}, #{rec.ratingAfter}, #{rec.delta}, #{rec.rankInContest}, #{rec.settledAt}) "
            + "ON CONFLICT (contest_id, user_id) DO NOTHING")
    int insertIfAbsent(@Param("rec") RatingRecordEntity rec);
}
