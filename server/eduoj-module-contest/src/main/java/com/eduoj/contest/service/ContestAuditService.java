package com.eduoj.contest.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.eduoj.contest.entity.ContestAuditLogEntity;
import com.eduoj.contest.mapper.ContestAuditLogMapper;
import com.eduoj.user.entity.UserEntity;
import com.eduoj.user.mapper.UserMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.stream.Collectors;

@Slf4j
@Service
@RequiredArgsConstructor
public class ContestAuditService {

    private final ContestAuditLogMapper contestAuditLogMapper;
    private final UserMapper userMapper;

    public void record(Long actorId, String contestId, String action, Map<String, Object> detail) {
        if (contestId == null || contestId.isBlank() || action == null || action.isBlank()) return;
        try {
            ContestAuditLogEntity entity = new ContestAuditLogEntity();
            entity.setId("cal-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12));
            entity.setContestId(contestId);
            entity.setActorId(actorId);
            entity.setAction(action);
            entity.setDetailJson(detail == null ? Map.of() : new LinkedHashMap<>(detail));
            entity.setCreatedAt(OffsetDateTime.now());
            contestAuditLogMapper.insert(entity);
        } catch (Exception ex) {
            // 审计失败不影响主流程
            log.warn("contest audit write failed contestId={} action={}: {}", contestId, action, ex.getMessage());
        }
    }

    public List<Map<String, Object>> list(String contestId, int limit) {
        int lim = Math.max(1, Math.min(limit, 200));
        List<ContestAuditLogEntity> rows = contestAuditLogMapper.selectList(Wrappers.lambdaQuery(ContestAuditLogEntity.class)
                .eq(ContestAuditLogEntity::getContestId, contestId)
                .orderByDesc(ContestAuditLogEntity::getCreatedAt)
                .last("limit " + lim));
        Map<Long, UserEntity> users = Map.of();
        List<Long> actorIds = rows.stream().map(ContestAuditLogEntity::getActorId).filter(Objects::nonNull).distinct().toList();
        if (!actorIds.isEmpty()) {
            users = userMapper.selectBatchIds(actorIds).stream()
                    .filter(Objects::nonNull)
                    .collect(Collectors.toMap(UserEntity::getId, u -> u, (a, b) -> a));
        }
        List<Map<String, Object>> out = new ArrayList<>();
        for (ContestAuditLogEntity row : rows) {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("id", row.getId());
            item.put("contestId", row.getContestId());
            item.put("action", row.getAction());
            item.put("detail", row.getDetailJson() == null ? Map.of() : row.getDetailJson());
            item.put("createdAt", row.getCreatedAt() == null ? null : row.getCreatedAt().toString());
            item.put("actorId", row.getActorId() == null ? null : String.valueOf(row.getActorId()));
            UserEntity actor = row.getActorId() == null ? null : users.get(row.getActorId());
            item.put("actorUsername", actor == null ? null : actor.getUsername());
            item.put("actorRealName", actor == null ? null : actor.getRealName());
            out.add(item);
        }
        return out;
    }
}
