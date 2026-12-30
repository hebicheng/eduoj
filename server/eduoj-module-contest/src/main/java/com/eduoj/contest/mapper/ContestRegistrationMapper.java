package com.eduoj.contest.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.eduoj.contest.entity.ContestRegistrationEntity;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

import java.time.OffsetDateTime;

@Mapper
public interface ContestRegistrationMapper extends BaseMapper<ContestRegistrationEntity> {
    @Insert("""
            INSERT INTO contest_registrations(contest_id, user_id, virtual, registered_at, virtual_start_at, virtual_end_at)
            VALUES (#{contestId}, #{userId}, #{virtual}, #{registeredAt}, #{virtualStartAt}, #{virtualEndAt})
            ON CONFLICT (contest_id, user_id, virtual) DO NOTHING
            """)
    int insertIfAbsent(ContestRegistrationEntity registration);

    @Select("SELECT id FROM contests WHERE id = #{id} FOR NO KEY UPDATE")
    String lockParticipantCount(@Param("id") String id);

    @Update("""
            UPDATE contests SET participants = (
                SELECT count(*) FROM contest_registrations WHERE contest_id = #{id} AND virtual = false
            ) WHERE id = #{id}
            """)
    int refreshParticipantCount(@Param("id") String id);

    /** 在调用方事务内加入。先串行化人数更新，再用新语句读取其他已提交的报名。 */
    default void joinOfficial(String contestId, Long userId) {
        var reg = new ContestRegistrationEntity();
        reg.setContestId(contestId);
        reg.setUserId(userId);
        reg.setVirtual(false);
        reg.setRegisteredAt(OffsetDateTime.now());
        if (insertIfAbsent(reg) == 0) return;
        // 不升级外键的 KEY SHARE 锁到 FOR UPDATE，避免不同学生同时入场时互锁。
        lockParticipantCount(contestId);
        refreshParticipantCount(contestId);
    }
}
