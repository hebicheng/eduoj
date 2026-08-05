package com.eduoj.contest.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.eduoj.contest.cache.ContestStandingCache;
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
 * 比赛调度：自动封榜（按 competitive.freeze 配置）+ dirty 榜单兜底自愈（docs/18 T6）。
 * 生命周期 phase 仍由 startAt/endAt 现算；此处只负责状态落库副作用。
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class ContestScheduleJob {

    private final ContestMapper contestMapper;
    private final ContestStandingService contestStandingService;
    private final ContestStandingCache contestStandingCache;
    private final ContestExamService contestExamService;

    @Scheduled(fixedDelayString = "${eduoj.contest.schedule-ms:15000}")
    public void tick() {
        autoFreeze();
        sweepDirty();
        closeEndedExams();
    }

    /** P1-4: 考试定时自动交卷（整场无人访问也会收卷） */
    private void closeEndedExams() {
        try {
            contestExamService.closeEndedExamSessions();
        } catch (Exception ex) {
            log.warn("exam auto-close sweep failed: {}", ex.getMessage());
        }
    }

    private void autoFreeze() {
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

    /**
     * T6: 扫描 standing:dirty:{contestId} 标记，全量重放自愈。
     * 增量更新失败(已写 dirty)或事件丢失场景下，≤15s 后榜单与提交流重放一致。
     * 重放失败不吞异常 → 事务回滚、dirty 保留；markDirty 续期 TTL 避免 1h 后兜底静默失效。
     */
    private void sweepDirty() {
        List<String> dirtyIds;
        try {
            dirtyIds = contestStandingCache.listDirtyContestIds();
        } catch (Exception ex) {
            log.warn("dirty sweep list failed: {}", ex.getMessage());
            return;
        }
        for (String contestId : dirtyIds) {
            try {
                ContestEntity contest = contestMapper.selectById(contestId);
                if (contest == null) {
                    // 比赛已删除：清掉孤儿标记
                    contestStandingCache.clearDirty(contestId);
                    continue;
                }
                contestStandingService.recomputeContest(contest); // 全量重放(行锁串行、幂等)；失败自然抛异常
                contestStandingCache.clearDirty(contestId);
                log.info("dirty standing self-healed contestId={}", contestId);
            } catch (Exception ex) {
                // 重放失败：续期 dirty(TTL 重刷)，下轮重试
                contestStandingCache.markDirty(contestId);
                log.warn("dirty standing retry failed contestId={}: {}", contestId, ex.getMessage());
            }
        }
    }

    private static Boolean asBool(Object raw) {
        if (raw instanceof Boolean b) return b;
        if (raw == null) return false;
        return Boolean.parseBoolean(String.valueOf(raw));
    }
}
