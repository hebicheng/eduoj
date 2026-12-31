package com.eduoj.system.mapper;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * 系统级统计/运维 SQL（评测机状态聚合 + 危险操作）。
 * 直接走原生 SQL，不依赖业务模块 Mapper，避免 system → 业务模块的循环依赖。
 */
@Mapper
public interface SystemStatsMapper {

    /** 待判提交数：已入队或判题中（judge_status: queued / compiling / running，兼容 judging） */
    @Select("SELECT COUNT(*) FROM submissions WHERE judge_status IN ('queued', 'compiling', 'running', 'judging')")
    long countPendingSubmissions();

    /** 重置全站 Rating 为初始值（users.rating DEFAULT 1500） */
    @Update("UPDATE users SET rating = 1500")
    int resetAllRatings();
}
