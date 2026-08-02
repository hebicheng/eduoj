package com.eduoj.contest.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.eduoj.contest.entity.ContestEntity;
import com.eduoj.contest.mapper.ContestMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;

/**
 * 比赛调度：自动封榜（按 competitive.freeze 配置）。
 * 生命周期 phase 仍由 startAt/endAt 现算；此处只负责状态落库副作用。
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class ContestScheduleJob {

    private final ContestMapper contestMapper;
    private final ContestStandingService contestStandingService;

    @Scheduled(fixedDelayString = "${eduoj.contest.schedule-ms:15000}")
    public void tick() {
        OffsetDateTime now = OffsetDateTime.now();
        // 仅扫描可能需要封榜的进行中比赛：未冻结、未归档、endAt 在未来/近过去窗口
        List<ContestEntity> contests = contestMapper.selectList(Wrappers.lambdaQuery(ContestEntity.class)
                .eq(ContestEntity::getFrozen, false)
                .ne(ContestEntity::getLifecycleStatus, "archived")
                .isNotNull(ContestEntity::getEndAt)
                .ge(ContestEntity::getEndAt, now.minusHours(6))
                .le(ContestEntity::getStartAt, now)
                .last("limit 200"));
        int frozen = 0;
        for (ContestEntity contest : contests) {
            try {
                Map<String, Object> competitive = contest.getCompetitiveConfig();
                if (competitive == null || !(competitive.get("freeze") instanceof Map<?, ?> freezeCfg)) continue;
                if (!Boolean.TRUE.equals(asBool(freezeCfg.get("enabled")))) continue;
                boolean wasFrozen = ContestAccess.freezeActive(contest);
                boolean nowFrozen = contestStandingService.ensureAutoFreeze(contest);
                if (!wasFrozen && nowFrozen) {
                    frozen += 1;
                }
            } catch (Exception ex) {
                log.warn("contest schedule failed id={}: {}", contest.getId(), ex.getMessage());
            }
        }
        if (frozen > 0) {
            log.info("contest auto-freeze applied count={}", frozen);
        }
    }

    private static Boolean asBool(Object raw) {
        if (raw instanceof Boolean b) return b;
        if (raw == null) return false;
        return Boolean.parseBoolean(String.valueOf(raw));
    }
}
