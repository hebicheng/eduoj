package com.eduoj.contest.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import org.springframework.dao.DuplicateKeyException;
import com.eduoj.contest.entity.ContestEntity;
import com.eduoj.contest.entity.ContestExamClientEntity;
import com.eduoj.contest.entity.ContestExamEventEntity;
import com.eduoj.contest.entity.ContestExamSessionEntity;
import com.eduoj.contest.entity.ContextProblemEntity;
import com.eduoj.contest.mapper.ContestExamClientMapper;
import com.eduoj.contest.mapper.ContestExamEventMapper;
import com.eduoj.contest.mapper.ContestExamSessionMapper;
import com.eduoj.contest.mapper.ContestMapper;
import com.eduoj.contest.mapper.ContextProblemMapper;
import com.eduoj.user.entity.UserEntity;
import com.eduoj.user.mapper.UserMapper;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

/**
 * 考试模式会话、行为审计与服务端门禁。
 *
 * <p>并发约定（避免 deadlock）：
 * 同一事务内锁/写顺序固定为：
 * {@code contest_exam_sessions → contest_exam_clients → contest_exam_events}。
 * 会话行只做窄字段更新，且同一请求内最多更新一次。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class ContestExamService {
    /** 心跳 15s + 网络抖动冗余：60s 内无心跳视为离线。 */
    private static final long OFFLINE_AFTER_SECONDS = 60;
    private static final Set<String> EVENT_TYPES = Set.of(
            "page_hidden", "page_visible", "window_blurred", "window_focused", "paste_detected",
            "navigation_attempted", "page_unloaded", "network_offline", "network_online",
            "handed_in"
    );
    private static final Set<String> RISK_EVENT_TYPES = Set.of(
            "page_hidden", "window_blurred", "paste_detected", "page_unloaded", "network_offline",
            "network_changed", "client_changed", "concurrent_client_detected"
    );

    private final ContestMapper contestMapper;
    private final ContestPermissionService contestPermissionService;
    private final ContestExamSessionMapper sessionMapper;
    private final ContestExamClientMapper clientMapper;
    private final ContestExamEventMapper eventMapper;
    private final ContextProblemMapper contextProblemMapper;
    private final TrustedClientIpResolver clientIpResolver;
    private final UserMapper userMapper;
    @Value("${eduoj.security.audit-ip-hash-secret:}")
    private String ipHashSecret;

    @Transactional
    public Map<String, Object> enter(Long userId, boolean canManageAll, String contestId,
                                     Map<String, Object> body, HttpServletRequest request) {
        ContestEntity contest = requireExamContest(contestId);
        ContestAccessDecision decision = contestPermissionService.decide(userId, canManageAll, contest);
        contestPermissionService.requireParticipant(decision, "进入考试");
        if (decision.manager()) throw ApiException.forbidden("比赛管理员不能以考生身份进入考试");
        requireRunning(contest);

        OffsetDateTime now = OffsetDateTime.now();
        ContestExamSessionEntity session = findSessionForUpdate(contestId, userId);
        boolean reentered = session != null;
        if (session == null) {
            // P1-5: 首进并发——两个事务都查不到会话（FOR UPDATE 无行不锁），双 insert 会撞
            // uk_contest_exam_sessions_contest_user 唯一约束；捕获 DuplicateKeyException 幂等返回
            session = new ContestExamSessionEntity();
            session.setId(id("es"));
            session.setContestId(contestId);
            session.setUserId(userId);
            session.setStatus("active");
            session.setEnteredAt(now);
            session.setLastSeenAt(now);
            try {
                sessionMapper.insert(session);
            } catch (DuplicateKeyException ex) {
                session = findSessionForUpdate(contestId, userId);
                if (session == null) throw ex;
                reentered = true;
            }
            record(session, "entered", null, null, Map.of());
        } else {
            if ("ended".equals(session.getStatus())) {
                throw new ApiException(ErrorCode.EXAM_HANDED_IN, "已交卷，不能再次进入考试");
            }
            touchSession(session, now, null, "active", null);
            record(session, "reentered", null, null, Map.of());
        }
        observeClient(session, body, request, now);
        return sessionView(session, reentered, contest);
    }

    @Transactional
    public Map<String, Object> heartbeat(Long userId, boolean canManageAll, String contestId,
                                         Map<String, Object> body, HttpServletRequest request) {
        ContestEntity contest = requireExamContest(contestId);
        ContestExamSessionEntity session = requireActiveSession(userId, canManageAll, contest);
        if (session == null) throw new ApiException(ErrorCode.EXAM_SESSION_REQUIRED, "请先确认进入考试");
        OffsetDateTime now = OffsetDateTime.now();
        Integer currentProblemId = intValue(body == null ? null : body.get("currentProblemId"));
        // 固定顺序：先 session，再 client
        touchSession(session, now, currentProblemId, null, null);
        observeClient(session, body, request, now);
        return sessionView(session, false, contest);
    }

    @Transactional
    public Map<String, Object> handIn(Long userId, boolean canManageAll, String contestId,
                                      Map<String, Object> body, HttpServletRequest request) {
        ContestEntity contest = requireExamContest(contestId);
        ContestAccessDecision decision = contestPermissionService.decide(userId, canManageAll, contest);
        if (decision.manager()) throw ApiException.forbidden("比赛管理员不能交卷");
        contestPermissionService.requireParticipant(decision, "交卷");
        ContestExamSessionEntity session = findSessionForUpdate(contestId, userId);
        if (session == null) throw new ApiException(ErrorCode.EXAM_SESSION_REQUIRED, "请先确认进入考试");
        finalizeSession(session, "handed_in", body);
        observeClient(session, body, request, OffsetDateTime.now());
        return sessionView(session, false, contest);
    }

    @Transactional
    public Map<String, Object> recordEvents(Long userId, boolean canManageAll, String contestId,
                                            Map<String, Object> body, HttpServletRequest request) {
        ContestEntity contest = requireExamContest(contestId);
        ContestExamSessionEntity session = requireActiveSession(userId, canManageAll, contest);
        if (session == null) throw new ApiException(ErrorCode.EXAM_SESSION_REQUIRED, "请先确认进入考试");
        OffsetDateTime now = OffsetDateTime.now();

        Object rawEvents = body == null ? null : body.get("events");
        List<?> events = rawEvents instanceof List<?> list ? list.stream().limit(50).toList() : List.of();

        // 当前题目只靠 heartbeat 的 currentProblemId 维护；事件路径只刷新 lastSeen
        touchSession(session, now, null, null, null);
        observeClient(session, body, request, now);

        int accepted = 0;
        for (Object raw : events) {
            if (!(raw instanceof Map<?, ?> source)) continue;
            String type = stringValue(source.get("type"));
            if (type == null || !EVENT_TYPES.contains(type) || "handed_in".equals(type)) continue;
            String clientEventId = stringValue(source.get("eventId"));
            if (clientEventId != null && eventMapper.selectCount(Wrappers.lambdaQuery(ContestExamEventEntity.class)
                    .eq(ContestExamEventEntity::getSessionId, session.getId())
                    .eq(ContestExamEventEntity::getClientEventId, clientEventId)) > 0) {
                continue;
            }
            Integer problemId = intValue(source.get("problemId"));
            record(session, type, clientEventId, problemId, mapValue(source.get("detail")));
            accepted++;
        }
        return Map.of("accepted", accepted);
    }

    @Transactional(readOnly = true)
    public Map<String, Object> current(Long userId, boolean canManageAll, String contestId) {
        ContestEntity contest = requireExamContest(contestId);
        ContestAccessDecision decision = contestPermissionService.decide(userId, canManageAll, contest);
        contestPermissionService.requireContentRead(decision);
        ContestExamSessionEntity session = findSession(contestId, userId);
        if (session == null) return Map.of("status", "not_started");
        // 只读路径不在此事务写库；结束态由 heartbeat / solve / proctor 懒关闭
        if (!"running".equals(ContestAccess.derivePhase(contest)) && "active".equals(session.getStatus())) {
            Map<String, Object> view = sessionView(session, false, contest);
            view.put("status", "ended");
            return view;
        }
        return sessionView(session, false, contest);
    }

    public void requireCandidateResourceAllowed(Long userId, boolean canManageAll, String contestId, String resourceName) {
        ContestEntity contest = contestMapper.selectById(contestId);
        if (contest == null || !Boolean.TRUE.equals(contest.getExamMode())) return;
        ContestAccessDecision decision = contestPermissionService.decide(userId, canManageAll, contest);
        if (!decision.manager()) {
            throw new ApiException(ErrorCode.FORBIDDEN, "考试模式下不可访问" + resourceName);
        }
    }

    /**
     * 考生作答门禁：须有 active 会话；比赛结束或已交卷不可继续。
     * <p>统一在本方法内对 session 行加锁；与 heartbeat/events 共用
     * session → client → event 的写顺序。
     */
    @Transactional
    public ContestExamSessionEntity requireActiveSession(Long userId, boolean canManageAll, ContestEntity contest) {
        if (!Boolean.TRUE.equals(contest.getExamMode())) return null;
        ContestAccessDecision decision = contestPermissionService.decide(userId, canManageAll, contest);
        if (decision.manager()) return null;

        // 先处理整场结束：bulk update，不持有单行锁，避免与 REQUIRES_NEW / 心跳交叉死锁
        if (!"running".equals(ContestAccess.derivePhase(contest))) {
            closeAllIfContestEnded(contest);
            throw new ApiException(ErrorCode.EXAM_HANDED_IN, "考试已结束，不能继续作答");
        }

        ContestExamSessionEntity session = findSessionForUpdate(contest.getId(), userId);
        if (session == null) throw new ApiException(ErrorCode.EXAM_SESSION_REQUIRED, "请先确认进入考试");
        if (!"active".equals(session.getStatus())) {
            throw new ApiException(ErrorCode.EXAM_HANDED_IN, "考试已结束，不能继续作答");
        }
        return session;
    }

    @Transactional
    public Map<String, Object> proctor(Long userId, boolean canManageAll, String contestId) {
        ContestEntity contest = requireExamContest(contestId);
        ContestAccess.ensureManage(userId, canManageAll, contest);
        closeAllIfContestEnded(contest);

        OffsetDateTime offlineAt = OffsetDateTime.now().minusSeconds(OFFLINE_AFTER_SECONDS);
        boolean contestRunning = "running".equals(ContestAccess.derivePhase(contest));
        List<ContestExamSessionEntity> sessions = sessionMapper.selectList(Wrappers.lambdaQuery(ContestExamSessionEntity.class)
                .eq(ContestExamSessionEntity::getContestId, contestId)
                .orderByDesc(ContestExamSessionEntity::getLastSeenAt));
        Map<Long, UserEntity> users = userMapper.selectByIds(sessions.stream()
                        .map(ContestExamSessionEntity::getUserId).distinct().toList())
                .stream().collect(Collectors.toMap(UserEntity::getId, user -> user, (a, b) -> a));
        Map<Integer, String> problemLabels = loadProblemLabels(contestId);

        // 监控页批量聚合：原实现对每考生 3 次查询（最新客户端 + 事件计数 ×2），会话多时放大明显
        List<String> sessionIds = sessions.stream()
                .map(ContestExamSessionEntity::getId).filter(java.util.Objects::nonNull).toList();
        // 每会话最新客户端：一次取回后按 lastSeenAt 取首条
        Map<String, ContestExamClientEntity> latestClientBySession = new java.util.HashMap<>();
        if (!sessionIds.isEmpty()) {
            List<ContestExamClientEntity> clients = clientMapper.selectList(Wrappers.lambdaQuery(ContestExamClientEntity.class)
                    .in(ContestExamClientEntity::getSessionId, sessionIds)
                    .orderByDesc(ContestExamClientEntity::getLastSeenAt));
            for (ContestExamClientEntity c : clients) {
                latestClientBySession.putIfAbsent(c.getSessionId(), c);
            }
        }
        // 事件计数：单条 GROUP BY 聚合（含风险事件条件计数）
        Map<String, long[]> eventCountsBySession = new java.util.HashMap<>();
        if (!sessionIds.isEmpty()) {
            String riskList = RISK_EVENT_TYPES.stream()
                    .map(t -> "'" + t.replace("'", "''") + "'").collect(java.util.stream.Collectors.joining(","));
            List<Map<String, Object>> agg = eventMapper.selectMaps(Wrappers.query(ContestExamEventEntity.class)
                    .select("session_id AS session_id",
                            "COUNT(*) AS cnt",
                            "COUNT(*) FILTER (WHERE event_type IN (" + riskList + ")) AS risk_cnt")
                    .in("session_id", sessionIds)
                    .groupBy("session_id"));
            for (Map<String, Object> row : agg) {
                Object sid = row.get("session_id");
                long cnt = row.get("cnt") instanceof Number n ? n.longValue() : 0L;
                long risk = row.get("risk_cnt") instanceof Number n ? n.longValue() : 0L;
                if (sid != null) eventCountsBySession.put(String.valueOf(sid), new long[]{cnt, risk});
            }
        }

        List<Map<String, Object>> rows = new ArrayList<>();
        for (ContestExamSessionEntity session : sessions) {
            ContestExamClientEntity client = latestClientBySession.get(session.getId());
            long[] ec = eventCountsBySession.getOrDefault(session.getId(), new long[]{0L, 0L});
            long events = ec[0];
            long riskEvents = ec[1];
            UserEntity candidate = users.get(session.getUserId());
            boolean active = "active".equals(session.getStatus()) && contestRunning;
            boolean offline = !active || session.getLastSeenAt() == null || session.getLastSeenAt().isBefore(offlineAt);
            String presence = !active ? "ended" : (offline ? "offline" : "online");
            Integer currentProblemId = session.getCurrentProblemId();
            String currentLabel = currentProblemId == null ? null
                    : problemLabels.getOrDefault(currentProblemId, "P" + currentProblemId);

            Map<String, Object> row = new LinkedHashMap<>();
            row.put("userId", String.valueOf(session.getUserId()));
            row.put("candidate", candidate == null ? Map.of("name", "未知用户") : Map.of(
                    "username", candidate.getUsername() == null ? "" : candidate.getUsername(),
                    "realName", candidate.getRealName() == null ? "" : candidate.getRealName(),
                    "studentNo", candidate.getStudentNo() == null ? "" : candidate.getStudentNo(),
                    "className", candidate.getClassName() == null ? "" : candidate.getClassName()));
            row.put("status", session.getStatus());
            row.put("presence", presence);
            row.put("online", "online".equals(presence));
            row.put("offline", offline);
            row.put("handedIn", "ended".equals(session.getStatus()));
            row.put("enteredAt", iso(session.getEnteredAt()));
            row.put("lastSeenAt", iso(session.getLastSeenAt()));
            row.put("endedAt", iso(session.getEndedAt()));
            row.put("currentProblemId", currentProblemId);
            row.put("currentProblemLabel", currentLabel);
            row.put("eventCount", events);
            row.put("riskEventCount", riskEvents);
            row.put("client", client == null ? Map.of() : clientView(client));
            rows.add(row);
        }
        long onlineCount = rows.stream().filter(r -> Boolean.TRUE.equals(r.get("online"))).count();
        long offlineCount = rows.stream().filter(r -> "offline".equals(r.get("presence"))).count();
        long handedInCount = rows.stream().filter(r -> Boolean.TRUE.equals(r.get("handedIn"))).count();
        long reviewCount = rows.stream().filter(r -> r.get("riskEventCount") instanceof Number n && n.longValue() > 0).count();
        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("online", onlineCount);
        summary.put("offline", offlineCount);
        summary.put("handedIn", handedInCount);
        summary.put("needsReview", reviewCount);
        summary.put("total", rows.size());
        return Map.of(
                "rows", rows,
                "summary", summary,
                "updatedAt", OffsetDateTime.now().toString(),
                "contestPhase", ContestAccess.derivePhase(contest),
                "offlineAfterSeconds", OFFLINE_AFTER_SECONDS
        );
    }

    @Transactional(readOnly = true)
    public List<Map<String, Object>> proctorEvents(Long userId, boolean canManageAll, String contestId, Long candidateId) {
        ContestEntity contest = requireExamContest(contestId);
        ContestAccess.ensureManage(userId, canManageAll, contest);
        ContestExamSessionEntity session = findSession(contestId, candidateId);
        if (session == null) return List.of();
        Map<Integer, String> problemLabels = loadProblemLabels(contestId);
        return eventMapper.selectList(Wrappers.lambdaQuery(ContestExamEventEntity.class)
                        .eq(ContestExamEventEntity::getSessionId, session.getId())
                        .orderByDesc(ContestExamEventEntity::getReceivedAt)
                        .last("limit 200"))
                .stream().map(event -> {
                    Map<String, Object> item = new LinkedHashMap<>();
                    item.put("id", event.getId());
                    item.put("type", event.getEventType());
                    item.put("problemId", event.getProblemId());
                    item.put("problemLabel", event.getProblemId() == null ? null
                            : problemLabels.getOrDefault(event.getProblemId(), "P" + event.getProblemId()));
                    item.put("clientTime", iso(event.getClientTime()));
                    item.put("receivedAt", iso(event.getReceivedAt()));
                    item.put("detail", event.getDetailJson() == null ? Map.of() : event.getDetailJson());
                    return item;
                }).toList();
    }

    private Map<Integer, String> loadProblemLabels(String contestId) {
        return contextProblemMapper.selectList(Wrappers.lambdaQuery(ContextProblemEntity.class)
                        .eq(ContextProblemEntity::getContextType, "contest")
                        .eq(ContextProblemEntity::getContextId, contestId))
                .stream()
                .filter(ref -> ref.getProblemId() != null)
                .collect(Collectors.toMap(
                        ContextProblemEntity::getProblemId,
                        ref -> ref.getLabel() == null || ref.getLabel().isBlank()
                                ? ("P" + ref.getProblemId()) : ref.getLabel(),
                        (a, b) -> a));
    }

    private ContestEntity requireExamContest(String contestId) {
        ContestEntity contest = contestMapper.selectById(contestId);
        if (contest == null) throw ApiException.notFound("比赛不存在");
        if (!Boolean.TRUE.equals(contest.getExamMode())) throw ApiException.notFound("考试不存在");
        return contest;
    }

    private void requireRunning(ContestEntity contest) {
        if (!"running".equals(ContestAccess.derivePhase(contest))) {
            throw new ApiException(ErrorCode.CONFLICT, "当前不在考试时间内");
        }
    }

    private ContestExamSessionEntity findSession(String contestId, Long userId) {
        return sessionMapper.selectOne(Wrappers.lambdaQuery(ContestExamSessionEntity.class)
                .eq(ContestExamSessionEntity::getContestId, contestId)
                .eq(ContestExamSessionEntity::getUserId, userId)
                .last("limit 1"));
    }

    /** 行锁会话，防止 heartbeat / events 并发交错更新。 */
    private ContestExamSessionEntity findSessionForUpdate(String contestId, Long userId) {
        return sessionMapper.selectOne(Wrappers.lambdaQuery(ContestExamSessionEntity.class)
                .eq(ContestExamSessionEntity::getContestId, contestId)
                .eq(ContestExamSessionEntity::getUserId, userId)
                .last("limit 1 for update"));
    }

    private void closeAllIfContestEnded(ContestEntity contest) {
        if ("running".equals(ContestAccess.derivePhase(contest))) return;
        OffsetDateTime now = OffsetDateTime.now();
        // 单条 bulk update，避免逐行锁定与心跳死锁
        sessionMapper.update(null, Wrappers.lambdaUpdate(ContestExamSessionEntity.class)
                .eq(ContestExamSessionEntity::getContestId, contest.getId())
                .eq(ContestExamSessionEntity::getStatus, "active")
                .set(ContestExamSessionEntity::getStatus, "ended")
                .set(ContestExamSessionEntity::getEndedAt, now)
                .set(ContestExamSessionEntity::getLastSeenAt, now)
                .set(ContestExamSessionEntity::getUpdatedAt, now));
    }

    /**
     * P1-4: 定时自动收卷——扫描仍有 active 会话且已过期的考试，bulk 结束会话。
     * 挂 ContestScheduleJob 15s 周期（整场无人访问也会自动交卷，不依赖心跳触发）。
     */
    public void closeEndedExamSessions() {
        List<Object> contestIds = sessionMapper.selectObjs(Wrappers.lambdaQuery(ContestExamSessionEntity.class)
                .select(ContestExamSessionEntity::getContestId)
                .eq(ContestExamSessionEntity::getStatus, "active")
                .groupBy(ContestExamSessionEntity::getContestId));
        for (Object raw : contestIds) {
            if (raw == null) continue;
            String contestId = String.valueOf(raw);
            try {
                ContestEntity contest = contestMapper.selectById(contestId);
                if (contest == null || !Boolean.TRUE.equals(contest.getExamMode())) continue;
                closeAllIfContestEnded(contest);
            } catch (Exception ex) {
                log.warn("exam auto-close failed contestId={}: {}", contestId, ex.getMessage());
            }
        }
    }

    private void finalizeSession(ContestExamSessionEntity session, String reason, Map<String, Object> body) {
        if (session == null || "ended".equals(session.getStatus())) return;
        OffsetDateTime now = OffsetDateTime.now();
        Integer currentProblemId = intValue(body == null ? null : body.get("currentProblemId"));
        touchSession(session, now, currentProblemId, "ended", now);
        String eventType = "handed_in".equals(reason) ? "handed_in" : "auto_ended";
        record(session, eventType, null, session.getCurrentProblemId(), Map.of("reason", reason));
    }

    /**
     * 窄字段更新会话。必须在 client / event 写入之前调用。
     */
    private void touchSession(ContestExamSessionEntity session, OffsetDateTime lastSeenAt,
                              Integer currentProblemId, String status, OffsetDateTime endedAt) {
        if (session == null || session.getId() == null) return;
        var update = Wrappers.lambdaUpdate(ContestExamSessionEntity.class)
                .eq(ContestExamSessionEntity::getId, session.getId())
                .set(ContestExamSessionEntity::getLastSeenAt, lastSeenAt)
                .set(ContestExamSessionEntity::getUpdatedAt, lastSeenAt);
        if (currentProblemId != null) {
            update.set(ContestExamSessionEntity::getCurrentProblemId, currentProblemId);
            session.setCurrentProblemId(currentProblemId);
        }
        if (status != null) {
            update.set(ContestExamSessionEntity::getStatus, status);
            session.setStatus(status);
        }
        if (endedAt != null) {
            update.set(ContestExamSessionEntity::getEndedAt, endedAt);
            session.setEndedAt(endedAt);
        }
        if ("active".equals(status)) {
            update.set(ContestExamSessionEntity::getEndedAt, null);
            session.setEndedAt(null);
        }
        sessionMapper.update(null, update);
        session.setLastSeenAt(lastSeenAt);
    }

    private void observeClient(ContestExamSessionEntity session, Map<String, Object> body,
                               HttpServletRequest request, OffsetDateTime now) {
        String clientInstanceId = stringValue(body == null ? null : body.get("clientInstanceId"));
        if (clientInstanceId == null || clientInstanceId.length() > 64) return;
        String ip = clientIpResolver.resolve(request);

        ContestExamClientEntity client = clientMapper.selectOne(Wrappers.lambdaQuery(ContestExamClientEntity.class)
                .eq(ContestExamClientEntity::getSessionId, session.getId())
                .eq(ContestExamClientEntity::getClientInstanceId, clientInstanceId)
                .last("limit 1 for update"));
        boolean newClient = client == null;
        String previousIpHash = newClient ? null : client.getLatestIpHash();
        String previousIpMasked = newClient ? null : client.getLatestIpMasked();
        String previousIpPrefix = newClient ? null : client.getLatestIpPrefix();
        String previousBrowser = newClient ? null : client.getBrowserName();
        String previousOs = newClient ? null : client.getOsName();
        if (client == null) {
            client = new ContestExamClientEntity();
            client.setId(id("ec"));
            client.setSessionId(session.getId());
            client.setClientInstanceId(clientInstanceId);
            client.setFirstSeenAt(now);
        }
        client.setLastSeenAt(now);
        client.setUserAgent(request == null ? null : request.getHeader("User-Agent"));
        String browser = browserName(client.getUserAgent());
        String os = osName(client.getUserAgent());
        client.setBrowserName(browser);
        client.setOsName(os);
        client.setDeviceType(deviceType(client.getUserAgent()));
        client.setTimezone(stringValue(body == null ? null : body.get("timezone")));
        client.setLanguage(stringValue(body == null ? null : body.get("language")));
        Map<String, Object> screen = mapValue(body == null ? null : body.get("screen"));
        client.setScreenWidth(intValue(screen.get("width")));
        client.setScreenHeight(intValue(screen.get("height")));
        client.setLatestIpHash(hash(ip));
        client.setLatestIpPrefix(ipPrefix(ip));
        client.setLatestIpMasked(mask(ip));
        client.setUpdatedAt(now);
        if (newClient) {
            client.setCreatedAt(now);
            try {
                clientMapper.insert(client);
            } catch (DuplicateKeyException ex) {
                // P1-5: 并发首插撞 uk_contest_exam_clients_session_instance 唯一约束——
                // 客户端行已由并发请求创建，本次心跳直接跳过（下次心跳走 update 分支）
                log.debug("exam client concurrent insert skipped sessionId={}", session.getId());
            }
        } else {
            // 窄更新，减少锁冲突面
            clientMapper.update(null, Wrappers.lambdaUpdate(ContestExamClientEntity.class)
                    .eq(ContestExamClientEntity::getId, client.getId())
                    .set(ContestExamClientEntity::getLastSeenAt, now)
                    .set(ContestExamClientEntity::getUserAgent, client.getUserAgent())
                    .set(ContestExamClientEntity::getBrowserName, browser)
                    .set(ContestExamClientEntity::getOsName, os)
                    .set(ContestExamClientEntity::getDeviceType, client.getDeviceType())
                    .set(ContestExamClientEntity::getTimezone, client.getTimezone())
                    .set(ContestExamClientEntity::getLanguage, client.getLanguage())
                    .set(ContestExamClientEntity::getScreenWidth, client.getScreenWidth())
                    .set(ContestExamClientEntity::getScreenHeight, client.getScreenHeight())
                    .set(ContestExamClientEntity::getLatestIpHash, client.getLatestIpHash())
                    .set(ContestExamClientEntity::getLatestIpPrefix, client.getLatestIpPrefix())
                    .set(ContestExamClientEntity::getLatestIpMasked, client.getLatestIpMasked())
                    .set(ContestExamClientEntity::getUpdatedAt, now));
        }

        if ("ended".equals(session.getStatus())) return;

        long otherClients = clientMapper.selectCount(Wrappers.lambdaQuery(ContestExamClientEntity.class)
                .eq(ContestExamClientEntity::getSessionId, session.getId())
                .ne(ContestExamClientEntity::getClientInstanceId, clientInstanceId)
                .ge(ContestExamClientEntity::getLastSeenAt, now.minusSeconds(OFFLINE_AFTER_SECONDS)));
        if (newClient) {
            record(session, "client_registered", null, null, Map.of("clientInstanceId", clientInstanceId));
        }
        if (!newClient && previousIpHash != null && !Objects.equals(previousIpHash, client.getLatestIpHash())) {
            record(session, "network_changed", null, null, Map.of(
                    "previousIp", previousIpMasked == null ? "unknown" : previousIpMasked,
                    "currentIp", client.getLatestIpMasked() == null ? "unknown" : client.getLatestIpMasked(),
                    "previousPrefix", previousIpPrefix == null ? "unknown" : previousIpPrefix,
                    "currentPrefix", client.getLatestIpPrefix() == null ? "unknown" : client.getLatestIpPrefix()
            ));
        }
        if (!newClient && (!Objects.equals(previousBrowser, browser) || !Objects.equals(previousOs, os))) {
            record(session, "client_changed", null, null, Map.of(
                    "previousBrowser", previousBrowser == null ? "unknown" : previousBrowser,
                    "currentBrowser", browser == null ? "unknown" : browser,
                    "previousOs", previousOs == null ? "unknown" : previousOs,
                    "currentOs", os == null ? "unknown" : os
            ));
        }
        if (otherClients > 0 && !hasRecentEvent(session.getId(), "concurrent_client_detected", now.minusSeconds(60))) {
            record(session, "concurrent_client_detected", null, null,
                    Map.of("clientInstanceId", clientInstanceId, "activeOtherClients", otherClients));
        }
    }

    private boolean hasRecentEvent(String sessionId, String eventType, OffsetDateTime since) {
        return eventMapper.selectCount(Wrappers.lambdaQuery(ContestExamEventEntity.class)
                .eq(ContestExamEventEntity::getSessionId, sessionId)
                .eq(ContestExamEventEntity::getEventType, eventType)
                .ge(ContestExamEventEntity::getReceivedAt, since)) > 0;
    }

    private void record(ContestExamSessionEntity session, String type, String clientEventId,
                        Integer problemId, Map<String, Object> detail) {
        ContestExamEventEntity event = new ContestExamEventEntity();
        event.setId(id("ee"));
        event.setSessionId(session.getId());
        event.setContestId(session.getContestId());
        event.setUserId(session.getUserId());
        event.setEventType(type);
        event.setClientEventId(clientEventId);
        event.setProblemId(problemId);
        event.setReceivedAt(OffsetDateTime.now());
        event.setDetailJson(detail == null ? Map.of() : detail);
        try {
            eventMapper.insert(event);
        } catch (DuplicateKeyException ex) {
            // P1-5: 并发同 clientEventId 双 insert 撞 uk_contest_exam_events_client_event——
            // 事件已存在（recordEvents 的 selectCount 是 check-then-act），幂等跳过
            log.debug("exam event concurrent insert skipped sessionId={} eventId={}", session.getId(), clientEventId);
        }
    }

    private Map<String, Object> sessionView(ContestExamSessionEntity session, boolean reentered, ContestEntity contest) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("sessionId", session.getId());
        out.put("status", session.getStatus());
        out.put("enteredAt", iso(session.getEnteredAt()));
        out.put("lastSeenAt", iso(session.getLastSeenAt()));
        out.put("endedAt", iso(session.getEndedAt()));
        out.put("currentProblemId", session.getCurrentProblemId());
        out.put("reentered", reentered);
        out.put("contestPhase", contest == null ? null : ContestAccess.derivePhase(contest));
        out.put("offlineAfterSeconds", OFFLINE_AFTER_SECONDS);
        return out;
    }

    private Map<String, Object> clientView(ContestExamClientEntity client) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("browser", client.getBrowserName() == null ? "unknown" : client.getBrowserName());
        out.put("os", client.getOsName() == null ? "unknown" : client.getOsName());
        out.put("deviceType", client.getDeviceType() == null ? "unknown" : client.getDeviceType());
        out.put("ip", client.getLatestIpMasked() == null ? "unknown" : client.getLatestIpMasked());
        out.put("lastSeenAt", iso(client.getLastSeenAt()));
        return out;
    }

    private String hash(String value) {
        if (value == null) return null;
        try {
            return java.util.HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest((ipHashSecret + "\u0000" + value).getBytes(StandardCharsets.UTF_8)));
        } catch (Exception ignored) {
            return null;
        }
    }

    private String mask(String ip) {
        if (ip == null) return null;
        return ip.contains(".")
                ? ip.replaceFirst("\\.[^.]+$", ".*")
                : ip.replaceFirst("(?i)(:[0-9a-f]{0,4}){4}$", "::*");
    }

    private String ipPrefix(String ip) {
        if (ip == null) return null;
        String[] p = ip.split("\\.");
        return p.length == 4 ? p[0] + "." + p[1] + "." + p[2] + ".0/24" : ip;
    }

    private String browserName(String ua) {
        if (ua == null) return null;
        if (ua.contains("Edg/")) return "Edge";
        if (ua.contains("Firefox/")) return "Firefox";
        if (ua.contains("Chrome/")) return "Chrome";
        if (ua.contains("Safari/")) return "Safari";
        return "Other";
    }

    private String osName(String ua) {
        if (ua == null) return null;
        if (ua.contains("Windows")) return "Windows";
        if (ua.contains("Mac OS")) return "macOS";
        if (ua.contains("Android")) return "Android";
        if (ua.contains("iPhone") || ua.contains("iPad")) return "iOS";
        if (ua.contains("Linux")) return "Linux";
        return "Other";
    }

    private String deviceType(String ua) {
        if (ua == null) return null;
        return ua.contains("Mobile") ? "mobile"
                : ua.contains("Tablet") || ua.contains("iPad") ? "tablet" : "desktop";
    }

    private String id(String prefix) {
        return prefix + "-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
    }

    private String iso(OffsetDateTime value) {
        return value == null ? null : value.toString();
    }

    private String stringValue(Object raw) {
        String value = raw == null ? null : String.valueOf(raw).trim();
        return value == null || value.isEmpty() ? null : value;
    }

    private Integer intValue(Object raw) {
        try {
            if (raw == null) return null;
            String text = String.valueOf(raw).trim();
            if (text.isEmpty()) return null;
            if (text.regionMatches(true, 0, "P", 0, 1) && text.length() > 1) {
                text = text.substring(1);
            }
            return Integer.valueOf(text);
        } catch (Exception ignored) {
            return null;
        }
    }

    private Map<String, Object> mapValue(Object raw) {
        if (!(raw instanceof Map<?, ?> source)) return Map.of();
        Map<String, Object> out = new LinkedHashMap<>();
        source.forEach((k, v) -> {
            if (k != null && v != null) out.put(String.valueOf(k), v);
        });
        return out;
    }
}
