package com.eduoj.contest.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.eduoj.contest.entity.ContestExamSessionEntity;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;

@Mapper
public interface ContestExamSessionMapper extends BaseMapper<ContestExamSessionEntity> {
    @Insert("""
            INSERT INTO contest_exam_sessions(id, contest_id, user_id, status, entered_at, last_seen_at)
            VALUES (#{id}, #{contestId}, #{userId}, #{status}, #{enteredAt}, #{lastSeenAt})
            ON CONFLICT (contest_id, user_id) DO NOTHING
            """)
    int insertIfAbsent(ContestExamSessionEntity session);
}
