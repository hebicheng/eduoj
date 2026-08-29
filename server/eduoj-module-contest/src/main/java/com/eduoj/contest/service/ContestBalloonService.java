package com.eduoj.contest.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.eduoj.contest.dto.ContestBalloonConfigView;
import com.eduoj.contest.dto.ContestBalloonView;
import com.eduoj.contest.entity.ContestBalloonDeliveryEntity;
import com.eduoj.contest.entity.ContestEntity;
import com.eduoj.contest.entity.ContextProblemEntity;
import com.eduoj.contest.mapper.ContestBalloonDeliveryMapper;
import com.eduoj.contest.mapper.ContestMapper;
import com.eduoj.contest.mapper.ContextProblemMapper;
import com.eduoj.common.error.ApiException;
import com.eduoj.submission.entity.SubmissionEntity;
import com.eduoj.submission.mapper.SubmissionMapper;
import com.eduoj.user.entity.UserEntity;
import com.eduoj.user.mapper.UserMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.stream.Collectors;

/**
 * ACM 赛制发气球：首次 AC 聚合 + 确认状态。
 *
 * <p>列表以「每用户每题的首次 official AC」为一条，一血为全场该题最早 AC；
 * 确认状态落库 contest_balloon_deliveries（GET 时物化，保证确认/撤回可定位稳定 id）。
 * 题目气球颜色配置存 contests.competitive_config.balloon，由 ContestAccess 读取。</p>
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class ContestBalloonService {

    private final ContestMapper contestMapper;
    private final SubmissionMapper submissionMapper;
    private final ContextProblemMapper contextProblemMapper;
    private final UserMapper userMapper;
    private final ContestBalloonDeliveryMapper deliveryMapper;
    private final ContestPermissionService contestPermissionService;

    /** 读取气球配置：能看比赛内容即可（榜单题头/配置页/发气球共用）。 */
    public ContestBalloonConfigView getConfig(Long userId, boolean canManageAll, String contestId) {
        ContestEntity contest = mustContest(contestId);
        ContestAccessDecision decision = contestPermissionService.decide(userId, canManageAll, contest);
        contestPermissionService.requireContentRead(decision);
        return new ContestBalloonConfigView(
                ContestAccess.balloonColors(contest),
                ContestAccess.balloonShowOnBoard(contest));
    }

    /** 保存气球配置：仅拥有者/超管。数据落 contests.competitive_config.balloon。 */
    @Transactional
    public ContestBalloonConfigView updateConfig(Long operatorId, boolean canManageAll, String contestId, Map<String, Object> body) {
        ContestEntity contest = mustContest(contestId);
        ContestAccess.ensureManage(operatorId, canManageAll, contest);
        Map<String, Object> balloon = new LinkedHashMap<>();
        if (body.get("colors") instanceof Map<?, ?> colorsRaw) {
            Map<String, String> colors = new LinkedHashMap<>();
            for (Map.Entry<?, ?> e : colorsRaw.entrySet()) {
                if (e.getKey() != null && e.getValue() != null && !String.valueOf(e.getValue()).isBlank()) {
                    // 前端 problemId 可能带 "P" 前缀（如 P123），统一归一化为纯数字，与 list() 取色 key 一致
                    String key = String.valueOf(e.getKey());
                    if (key.length() > 1 && (key.charAt(0) == 'P' || key.charAt(0) == 'p')
                            && key.substring(1).chars().allMatch(Character::isDigit)) {
                        key = key.substring(1);
                    }
                    colors.put(key, String.valueOf(e.getValue()));
                }
            }
            balloon.put("colors", colors);
        }
        if (body.containsKey("showOnBoard")) {
            balloon.put("showOnBoard", Boolean.parseBoolean(String.valueOf(body.get("showOnBoard"))));
        }
        if (balloon.isEmpty()) {
            throw ApiException.conflict("未提供任何气球配置变更");
        }
        ContestAccess.putBalloonConfig(contest, balloon);
        contestMapper.updateById(contest);
        return new ContestBalloonConfigView(
                ContestAccess.balloonColors(contest),
                ContestAccess.balloonShowOnBoard(contest));
    }

    /** 发气球列表：首次 official AC（按 AC 时间升序）。 */
    @Transactional
    public List<ContestBalloonView> list(Long operatorId, boolean canManageAll, String contestId) {
        ContestEntity contest = mustContest(contestId);
        ContestAccess.ensureManage(operatorId, canManageAll, contest);
        requireBalloonEligible(contest);

        Map<Integer, String> labels = problemLabels(contestId);

        // 首次 AC：按 (userId, problemId) 聚合取最早提交
        Map<String, SubmissionEntity> firstByKey = new LinkedHashMap<>();
        for (SubmissionEntity sub : listOfficialAc(contestId)) {
            if (sub.getUserId() == null || sub.getProblemId() == null || sub.getSubmittedAt() == null) continue;
            String label = labels.get(sub.getProblemId());
            if (label == null || label.isBlank()) continue;
            String key = sub.getUserId() + ":" + sub.getProblemId();
            SubmissionEntity prev = firstByKey.get(key);
            if (prev == null || sub.getSubmittedAt().isBefore(prev.getSubmittedAt())) {
                firstByKey.put(key, sub);
            }
        }
        if (firstByKey.isEmpty()) return List.of();

        // 一血：每 label 首次 AC 时间最早的用户（与榜单 buildProblemStats 口径一致）
        Map<String, Long> firstBloodByLabel = new LinkedHashMap<>();
        for (SubmissionEntity sub : firstByKey.values()) {
            String label = labels.get(sub.getProblemId());
            Long prevUser = firstBloodByLabel.get(label);
            SubmissionEntity prevSub = prevUser == null ? null : findSub(firstByKey, prevUser, sub.getProblemId());
            if (prevSub == null || sub.getSubmittedAt().isBefore(prevSub.getSubmittedAt())) {
                firstBloodByLabel.put(label, sub.getUserId());
            }
        }

        // 确认状态物化：不存在的行补 insert（保留已有 confirmed 状态），保证前端可拿到稳定 id
        Map<String, ContestBalloonDeliveryEntity> existingByKey = deliveryMapper.selectList(
                        Wrappers.lambdaQuery(ContestBalloonDeliveryEntity.class)
                                .eq(ContestBalloonDeliveryEntity::getContestId, contestId))
                .stream().collect(Collectors.toMap(
                        d -> d.getUserId() + ":" + d.getProblemId(),
                        d -> d, (a, b) -> a));
        List<ContestBalloonDeliveryEntity> toInsert = new ArrayList<>();
        for (SubmissionEntity sub : firstByKey.values()) {
            String key = sub.getUserId() + ":" + sub.getProblemId();
            if (!existingByKey.containsKey(key)) {
                ContestBalloonDeliveryEntity delivery = new ContestBalloonDeliveryEntity();
                delivery.setContestId(contestId);
                delivery.setUserId(sub.getUserId());
                delivery.setProblemId(sub.getProblemId());
                delivery.setConfirmed(false);
                delivery.setCreatedAt(OffsetDateTime.now());
                toInsert.add(delivery);
            }
        }
        if (!toInsert.isEmpty()) {
            for (ContestBalloonDeliveryEntity d : toInsert) deliveryMapper.insert(d);
            existingByKey.clear();
            deliveryMapper.selectList(Wrappers.lambdaQuery(ContestBalloonDeliveryEntity.class)
                            .eq(ContestBalloonDeliveryEntity::getContestId, contestId))
                    .forEach(d -> existingByKey.put(d.getUserId() + ":" + d.getProblemId(), d));
        }

        Map<Long, UserEntity> users = loadUsers(firstByKey.values().stream().map(SubmissionEntity::getUserId).toList());
        Map<String, String> colors = ContestAccess.balloonColors(contest);

        List<ContestBalloonView> views = new ArrayList<>();
        for (SubmissionEntity sub : firstByKey.values()) {
            String label = labels.get(sub.getProblemId());
            ContestBalloonDeliveryEntity delivery = existingByKey.get(sub.getUserId() + ":" + sub.getProblemId());
            UserEntity user = users.get(sub.getUserId());
            views.add(ContestBalloonView.builder()
                    .id(delivery == null ? null : delivery.getId())
                    .userId(sub.getUserId())
                    .username(user == null ? null : user.getUsername())
                    .realName(user == null ? null : user.getRealName())
                    .avatarUrl(user == null ? null : user.getAvatarUrl())
                    .problemId("P" + sub.getProblemId())
                    .problemLabel(label)
                    .color(colors.get(String.valueOf(sub.getProblemId())))
                    .firstBlood(Objects.equals(firstBloodByLabel.get(label), sub.getUserId()))
                    .confirmed(delivery != null && Boolean.TRUE.equals(delivery.getConfirmed()))
                    .confirmedBy(delivery == null ? null : delivery.getConfirmedBy())
                    .confirmedAt(delivery == null || delivery.getConfirmedAt() == null ? null : delivery.getConfirmedAt().toString())
                    .submittedAt(sub.getSubmittedAt().toString())
                    .build());
        }
        views.sort(Comparator.comparing(ContestBalloonView::submittedAt, Comparator.nullsLast(Comparator.naturalOrder())));
        return views;
    }

    /** 确认（发气球）：幂等。 */
    @Transactional
    public void confirm(Long operatorId, boolean canManageAll, String contestId, Long deliveryId) {
        ContestEntity contest = mustContest(contestId);
        ContestAccess.ensureManage(operatorId, canManageAll, contest);
        ContestBalloonDeliveryEntity delivery = requireDelivery(contestId, deliveryId);
        if (Boolean.TRUE.equals(delivery.getConfirmed())) return;
        delivery.setConfirmed(true);
        delivery.setConfirmedBy(operatorId);
        delivery.setConfirmedAt(OffsetDateTime.now());
        deliveryMapper.updateById(delivery);
    }

    /** 撤回确认（取消发气球）：幂等。 */
    @Transactional
    public void unconfirm(Long operatorId, boolean canManageAll, String contestId, Long deliveryId) {
        ContestEntity contest = mustContest(contestId);
        ContestAccess.ensureManage(operatorId, canManageAll, contest);
        ContestBalloonDeliveryEntity delivery = requireDelivery(contestId, deliveryId);
        if (!Boolean.TRUE.equals(delivery.getConfirmed())) return;
        delivery.setConfirmed(false);
        delivery.setConfirmedBy(null);
        delivery.setConfirmedAt(null);
        deliveryMapper.updateById(delivery);
    }

    // ---------- 私有辅助 ----------

    private void requireBalloonEligible(ContestEntity contest) {
        if ("course".equals(contest.getOrigin())) {
            throw ApiException.conflict("课程活动不支持发气球");
        }
        if ("OI".equalsIgnoreCase(contest.getFormat())) {
            throw ApiException.conflict("仅 ACM 赛制支持发气球");
        }
    }

    private List<SubmissionEntity> listOfficialAc(String contestId) {
        // 气球只看 userId/problemId/submittedAt，投影排除 code/testcase_results 大字段
        return submissionMapper.selectList(Wrappers.lambdaQuery(SubmissionEntity.class)
                .select(SubmissionEntity::getId, SubmissionEntity::getUserId, SubmissionEntity::getProblemId,
                        SubmissionEntity::getContestRunKind, SubmissionEntity::getContestScoreEligible,
                        SubmissionEntity::getVerdict, SubmissionEntity::getSubmittedAt)
                .eq(SubmissionEntity::getContextType, "contest")
                .eq(SubmissionEntity::getContextId, contestId)
                .eq(SubmissionEntity::getContestRunKind, "official")
                .eq(SubmissionEntity::getContestScoreEligible, true)
                .eq(SubmissionEntity::getVerdict, "AC"));
    }

    private Map<Integer, String> problemLabels(String contestId) {
        return contextProblemMapper.selectList(Wrappers.lambdaQuery(ContextProblemEntity.class)
                        .eq(ContextProblemEntity::getContextType, "contest")
                        .eq(ContextProblemEntity::getContextId, contestId))
                .stream()
                .filter(p -> p.getProblemId() != null && p.getLabel() != null)
                .collect(Collectors.toMap(ContextProblemEntity::getProblemId, ContextProblemEntity::getLabel, (a, b) -> a));
    }

    private Map<Long, UserEntity> loadUsers(List<Long> ids) {
        if (ids == null || ids.isEmpty()) return Map.of();
        return userMapper.selectBatchIds(ids).stream()
                .filter(Objects::nonNull)
                .collect(Collectors.toMap(UserEntity::getId, u -> u, (a, b) -> a));
    }

    private SubmissionEntity findSub(Map<String, SubmissionEntity> byKey, Long userId, Integer problemId) {
        if (userId == null) return null;
        return byKey.get(userId + ":" + problemId);
    }

    private ContestEntity mustContest(String contestId) {
        ContestEntity contest = contestMapper.selectById(contestId);
        if (contest == null) throw ApiException.notFound("比赛不存在");
        return contest;
    }

    private ContestBalloonDeliveryEntity requireDelivery(String contestId, Long deliveryId) {
        if (deliveryId == null) throw ApiException.notFound("气球记录不存在");
        ContestBalloonDeliveryEntity delivery = deliveryMapper.selectById(deliveryId);
        if (delivery == null || !contestId.equals(delivery.getContestId())) {
            throw ApiException.notFound("气球记录不存在");
        }
        return delivery;
    }
}
