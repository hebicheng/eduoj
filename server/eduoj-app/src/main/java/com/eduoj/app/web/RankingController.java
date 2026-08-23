package com.eduoj.app.web;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.eduoj.common.api.ApiResponse;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.contest.entity.RatingRecordEntity;
import com.eduoj.contest.mapper.RatingRecordMapper;
import com.eduoj.course.service.AssignmentService;
import com.eduoj.submission.entity.SubmissionEntity;
import com.eduoj.submission.mapper.SubmissionMapper;
import com.eduoj.user.entity.UserEntity;
import com.eduoj.user.mapper.UserMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;

/**
 * 排行榜（app 聚合层：依赖 user/contest/course/submission，避免模块间循环依赖）。
 * scope: course(课程能力) | weekly | monthly | total | rating
 * - course：全站学生按跨课程 graded 考试得分率均值×100 排序（与"我的课程"课程均分同口径，不区分具体课程）
 * - weekly/monthly/total：sort=rating(当前 Rating 降序) | solved(AC 题数降序)，delta 列=周期变化
 * - rating：仅按当前 Rating 排序，delta 列=近 30 天变化
 */
@RestController
@RequiredArgsConstructor
public class RankingController {

    private final UserMapper userMapper;
    private final RatingRecordMapper ratingRecordMapper;
    private final SubmissionMapper submissionMapper;
    private final AssignmentService assignmentService;

    /** 排行行：score=主分（rating/solved/课程得分），delta=变化列，moverDelta=冲榜先锋排序专用（近 30 天变化） */
    private record Row(Long userId, int score, int solved, int rating, int delta, int moverDelta) {
    }

    @GetMapping("/api/ranking")
    public ApiResponse<Map<String, Object>> ranking(@AuthenticationPrincipal AuthPrincipal me,
                                                    @RequestParam(name = "scope", defaultValue = "total") String scope,
                                                    @RequestParam(name = "sort", defaultValue = "rating") String sort,
                                                    @RequestParam(name = "pageNo", defaultValue = "1") int pageNo,
                                                    @RequestParam(name = "pageSize", defaultValue = "20") int pageSize) {
        String scopeKey = normalize(scope, "total");
        String sortKey = "solved".equals(normalize(sort, "rating")) ? "solved" : "rating";
        int pn = Math.max(1, pageNo);
        int ps = Math.max(1, Math.min(pageSize, 100));
        Long meId = me == null ? null : me.userId();

        List<Row> rows = new ArrayList<>();
        String period = "all";
        OffsetDateTime now = OffsetDateTime.now();

        if ("course".equals(scopeKey)) {
            period = "course";
            // 课程能力排行：全站学生按跨课程 graded 考试得分率均值排序（不区分具体课程）
            List<AssignmentService.CourseRankRow> ranking = assignmentService.courseAbilityRanking(me == null ? 0 : me.userId());
            if (!ranking.isEmpty()) {
                Map<Long, UserEntity> userMap = userMapper.selectBatchIds(ranking.stream().map(AssignmentService.CourseRankRow::userId).toList())
                        .stream().collect(java.util.stream.Collectors.toMap(UserEntity::getId, u -> u, (a, b) -> a));
                for (AssignmentService.CourseRankRow r : ranking) {
                    UserEntity u = userMap.get(r.userId());
                    if (u == null || !isStudent(u)) continue; // 仅学生上榜
                    int rating = u.getRating() == null ? 1500 : u.getRating();
                    int solved = u.getSolved() == null ? 0 : u.getSolved();
                    rows.add(new Row(r.userId(), r.score(), solved, rating, 0, 0));
                }
            }
            Map<String, Object> result = assemble(rows, meId, pn, ps, scopeKey, sortKey, period, null, now);
            return ApiResponse.ok(result);
        }

        // ── 周榜/月榜/总榜/Rating：全站 active 用户 ──
        OffsetDateTime deltaStart;
        switch (scopeKey) {
            case "weekly" -> { period = "week"; deltaStart = now.minusDays(7); }
            case "monthly" -> { period = "month"; deltaStart = now.minusDays(30); }
            case "rating" -> { period = "all"; deltaStart = now.minusDays(30); }
            default -> { scopeKey = "total"; period = "all"; deltaStart = null; } // 累计
        }

        List<UserEntity> users = userMapper.selectList(Wrappers.lambdaQuery(UserEntity.class)
                .eq(UserEntity::getStatus, "active"))
                .stream()
                .filter(this::isStudent)
                .toList();

        // delta：rating 变化（周/月按周期，total 按累计，rating 按近 30 天）
        Map<Long, Integer> ratingDelta = new HashMap<>();
        if (deltaStart != null) {
            List<RatingRecordEntity> recs = ratingRecordMapper.selectList(Wrappers.lambdaQuery(RatingRecordEntity.class)
                    .ge(RatingRecordEntity::getSettledAt, deltaStart));
            for (RatingRecordEntity rec : recs) {
                if (rec.getUserId() == null) continue;
                ratingDelta.merge(rec.getUserId(), rec.getDelta() == null ? 0 : rec.getDelta(), Integer::sum);
            }
        } else {
            // 累计 delta（总榜）：全部 rating_records 求和
            List<RatingRecordEntity> recs = ratingRecordMapper.selectList(Wrappers.lambdaQuery(RatingRecordEntity.class));
            for (RatingRecordEntity rec : recs) {
                if (rec.getUserId() == null) continue;
                ratingDelta.merge(rec.getUserId(), rec.getDelta() == null ? 0 : rec.getDelta(), Integer::sum);
            }
        }
        // AC 数：users.solved 快照未维护（恒 0），从 submissions 实时聚合（全场景 AC 去重 problem_id）
        Map<Long, Integer> solvedCount = new HashMap<>();
        {
            List<SubmissionEntity> allAc = submissionMapper.selectList(Wrappers.lambdaQuery(SubmissionEntity.class)
                    .select(SubmissionEntity::getUserId, SubmissionEntity::getProblemId)
                    .eq(SubmissionEntity::getJudgeStatus, "finished")
                    .eq(SubmissionEntity::getVerdict, "AC")
                    .eq(SubmissionEntity::getContextType, "public") // 全站解题数口径=公开刷题（对齐个人主页 solvedCount）
                    .and(w -> w.eq(SubmissionEntity::getRejudgeRunKind, "submit").or().isNull(SubmissionEntity::getRejudgeRunKind)));
            Map<Long, java.util.Set<Integer>> seen = new HashMap<>();
            for (SubmissionEntity s : allAc) {
                if (s.getUserId() == null || s.getProblemId() == null) continue;
                seen.computeIfAbsent(s.getUserId(), k -> new java.util.HashSet<>()).add(s.getProblemId());
            }
            seen.forEach((uid, set) -> solvedCount.put(uid, set.size()));
        }
        // solved 排序的 delta：周期内新增 AC（按 submitted_at 过滤去重 problem_id；total 无 delta 列）
        Map<Long, Integer> solvedDelta = new HashMap<>();
        if ("solved".equals(sortKey) && deltaStart != null) {
            List<SubmissionEntity> subs = submissionMapper.selectList(Wrappers.lambdaQuery(SubmissionEntity.class)
                    .select(SubmissionEntity::getUserId, SubmissionEntity::getProblemId)
                    .eq(SubmissionEntity::getJudgeStatus, "finished")
                    .eq(SubmissionEntity::getVerdict, "AC")
                    .eq(SubmissionEntity::getContextType, "public") // 全站解题数口径=公开刷题（对齐个人主页 solvedCount）
                    .and(w -> w.eq(SubmissionEntity::getRejudgeRunKind, "submit").or().isNull(SubmissionEntity::getRejudgeRunKind))
                    .ge(SubmissionEntity::getSubmittedAt, deltaStart));
            Map<Long, java.util.Set<Integer>> seen = new HashMap<>();
            for (SubmissionEntity s : subs) {
                if (s.getUserId() == null || s.getProblemId() == null) continue;
                seen.computeIfAbsent(s.getUserId(), k -> new java.util.HashSet<>()).add(s.getProblemId());
            }
            seen.forEach((uid, set) -> solvedDelta.put(uid, set.size()));
        }

        // 冲榜先锋专用：始终按「近 30 天变化」排序（周/月/rating 的 delta 已是周期变化，直接用；总榜需另算近 30 天）
        Map<Long, Integer> moverDelta;
        if ("total".equals(scopeKey)) {
            moverDelta = new HashMap<>();
            OffsetDateTime r30 = now.minusDays(30);
            if ("solved".equals(sortKey)) {
                List<SubmissionEntity> subs = submissionMapper.selectList(Wrappers.lambdaQuery(SubmissionEntity.class)
                        .select(SubmissionEntity::getUserId, SubmissionEntity::getProblemId)
                        .eq(SubmissionEntity::getJudgeStatus, "finished")
                        .eq(SubmissionEntity::getVerdict, "AC")
                        .eq(SubmissionEntity::getContextType, "public") // 全站解题数口径=公开刷题（对齐个人主页 solvedCount）
                        .and(w -> w.eq(SubmissionEntity::getRejudgeRunKind, "submit").or().isNull(SubmissionEntity::getRejudgeRunKind))
                        .ge(SubmissionEntity::getSubmittedAt, r30));
                Map<Long, java.util.Set<Integer>> seen = new HashMap<>();
                for (SubmissionEntity s : subs) {
                    if (s.getUserId() == null || s.getProblemId() == null) continue;
                    seen.computeIfAbsent(s.getUserId(), k -> new java.util.HashSet<>()).add(s.getProblemId());
                }
                seen.forEach((uid, set) -> moverDelta.put(uid, set.size()));
            } else {
                List<RatingRecordEntity> recs = ratingRecordMapper.selectList(Wrappers.lambdaQuery(RatingRecordEntity.class)
                        .ge(RatingRecordEntity::getSettledAt, r30));
                for (RatingRecordEntity rec : recs) {
                    if (rec.getUserId() == null) continue;
                    moverDelta.merge(rec.getUserId(), rec.getDelta() == null ? 0 : rec.getDelta(), Integer::sum);
                }
            }
        } else {
            moverDelta = "solved".equals(sortKey) ? solvedDelta : ratingDelta;
        }

        for (UserEntity u : users) {
            int rating = u.getRating() == null ? 1500 : u.getRating();
            int solved = solvedCount.getOrDefault(u.getId(), 0);
            int delta = "solved".equals(sortKey) ? solvedDelta.getOrDefault(u.getId(), 0) : ratingDelta.getOrDefault(u.getId(), 0);
            int score = "solved".equals(sortKey) ? solved : rating;
            rows.add(new Row(u.getId(), score, solved, rating, delta, moverDelta.getOrDefault(u.getId(), 0)));
        }
        rows.sort(Comparator.comparingInt((Row r) -> r.score).reversed()
                .thenComparing(r -> r.userId));

        Map<String, Object> result = assemble(rows, meId, pn, ps, scopeKey, sortKey, period, null, now);
        return ApiResponse.ok(result);
    }

    /** 学生身份：active 且角色含 USER（教师/管理员/超管不上榜） */
    private boolean isStudent(UserEntity u) {
        if (u == null || u.getRoles() == null) return false;
        return u.getRoles().contains("USER");
    }

    /** 组装视图（rows 分页切片 + podium/movers/myPosition 基于全量；复用前端 RankingRow/RankingBoard 形状） */
    private Map<String, Object> assemble(List<Row> rows, Long meId, int pageNo, int pageSize, String scope, String sort,
                                         String period, String courseName, OffsetDateTime now) {
        Map<Long, UserEntity> userMap = rows.isEmpty() ? Map.of()
                : userMapper.selectBatchIds(rows.stream().map(Row::userId).toList())
                .stream().collect(java.util.stream.Collectors.toMap(UserEntity::getId, u -> u, (a, b) -> a));
        int total = rows.size();
        // 全量排名编号
        Map<Long, Integer> rankByUser = new HashMap<>();
        int rk = 0;
        for (Row r : rows) {
            rk += 1;
            rankByUser.put(r.userId(), rk);
        }
        // 分页切片（按已排序的 rows 顺序）
        int from = Math.max(0, (pageNo - 1) * pageSize);
        int to = Math.min(total, from + pageSize);
        List<Row> pageRows = from >= total ? List.of() : rows.subList(from, to);
        List<Map<String, Object>> list = new ArrayList<>();
        for (Row r : pageRows) {
            UserEntity u = userMap.get(r.userId());
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("rank", rankByUser.getOrDefault(r.userId(), 0));
            item.put("userId", String.valueOf(r.userId()));
            item.put("username", u == null ? null : u.getUsername());
            item.put("realName", u == null ? null : u.getRealName());
            item.put("avatarText", u == null ? null : u.getAvatarText());
            item.put("avatarUrl", u == null ? null : u.getAvatarUrl());
            item.put("className", u == null ? null : u.getClassName());
            item.put("department", u == null ? null : u.getDepartment());
            item.put("rating", r.rating());
            item.put("solved", r.solved());
            item.put("delta", r.delta());
            item.put("score", r.score());
            item.put("tier", tier(r.rating()));
            list.add(item);
        }
        // 我的位置（基于全量；可能在当前页之外）
        Map<String, Object> myPosition = null;
        if (meId != null) {
            for (Row r : rows) {
                if (Objects.equals(r.userId(), meId)) {
                    UserEntity u = userMap.get(r.userId());
                    myPosition = new LinkedHashMap<>();
                    myPosition.put("rank", rankByUser.getOrDefault(r.userId(), 0));
                    myPosition.put("userId", String.valueOf(r.userId()));
                    myPosition.put("username", u == null ? null : u.getUsername());
                    myPosition.put("realName", u == null ? null : u.getRealName());
                    myPosition.put("avatarText", u == null ? null : u.getAvatarText());
                    myPosition.put("avatarUrl", u == null ? null : u.getAvatarUrl());
                    myPosition.put("rating", r.rating());
                    myPosition.put("solved", r.solved());
                    myPosition.put("delta", r.delta());
                    myPosition.put("score", r.score());
                    int gap = 0;
                    if (rankByUser.getOrDefault(r.userId(), 0) > 1) {
                        Row prev = rows.get(rankByUser.get(r.userId()) - 2);
                        gap = Math.max(0, prev.score() - r.score());
                    }
                    myPosition.put("gapToPrev", gap);
                    myPosition.put("hint", gap == 0 ? "你已位于前列"
                            : ("距上一名还差 " + gap + ("course".equals(scope) ? " 分" : "solved".equals(sort) ? " 题" : " Rating")));
                    break;
                }
            }
        }

        // 领奖台：全量榜前 3（不随分页变化）
        List<Map<String, Object>> podium = new ArrayList<>();
        for (Row r : rows.stream().limit(3).toList()) {
            UserEntity u = userMap.get(r.userId());
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("rank", rankByUser.getOrDefault(r.userId(), 0));
            item.put("userId", String.valueOf(r.userId()));
            item.put("username", u == null ? null : u.getUsername());
            item.put("realName", u == null ? null : u.getRealName());
            item.put("avatarText", u == null ? null : u.getAvatarText());
            item.put("avatarUrl", u == null ? null : u.getAvatarUrl());
            item.put("rating", r.rating());
            item.put("solved", r.solved());
            item.put("delta", r.delta());
            item.put("score", r.score());
            item.put("tier", tier(r.rating()));
            podium.add(item);
        }
        // 冲榜先锋：按 moverDelta（近 30 天/周期变化）排序取前 3，从全量 rows 构建（不随分页变化）
        Map<Long, Map<String, Object>> itemByUser = new HashMap<>();
        Map<Long, Integer> moverByUser = new HashMap<>();
        for (Row r : rows) {
            UserEntity u = userMap.get(r.userId());
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("rank", rankByUser.getOrDefault(r.userId(), 0));
            item.put("userId", String.valueOf(r.userId()));
            item.put("username", u == null ? null : u.getUsername());
            item.put("realName", u == null ? null : u.getRealName());
            item.put("avatarText", u == null ? null : u.getAvatarText());
            item.put("avatarUrl", u == null ? null : u.getAvatarUrl());
            item.put("rating", r.rating());
            item.put("solved", r.solved());
            item.put("delta", r.delta());
            item.put("score", r.score());
            item.put("tier", tier(r.rating()));
            itemByUser.put(r.userId(), item);
            moverByUser.put(r.userId(), r.moverDelta());
        }
        List<Map<String, Object>> movers = rows.stream()
                .sorted(Comparator.comparingInt(Row::moverDelta).reversed()
                        .thenComparing(r -> r.userId))
                .limit(3)
                .map(r -> itemByUser.get(r.userId()))
                .filter(Objects::nonNull)
                .toList();
        // 冲榜先锋数字用 moverDelta（与列表 delta 列口径解耦：总榜列表显示累计、冲榜显示近 30 天）
        movers.forEach(m -> m.put("delta", moverByUser.getOrDefault(Long.valueOf(String.valueOf(m.get("userId"))), 0)));

        Map<String, Object> meta = new LinkedHashMap<>();
        meta.put("scope", scope);
        meta.put("period", period);
        meta.put("sort", sort);
        meta.put("scopeLabel", scopeLabel(scope, courseName));
        meta.put("courseName", courseName);
        meta.put("memberCount", total);
        meta.put("total", total);
        meta.put("pageNo", pageNo);
        meta.put("pageSize", pageSize);
        meta.put("updatedAt", now.toString());

        Map<String, Object> data = new LinkedHashMap<>();
        data.put("meta", meta);
        data.put("rows", list);
        data.put("podium", podium);
        data.put("myPosition", myPosition);
        data.put("weeklyMovers", movers);
        return data;
    }

    private static String normalize(String v, String def) {
        return v == null || v.isBlank() ? def : v.trim().toLowerCase(Locale.ROOT);
    }

    private static String scopeLabel(String scope, String courseName) {
        return switch (scope) {
            case "course" -> courseName == null ? "课程" : courseName;
            case "weekly" -> "周榜";
            case "monthly" -> "月榜";
            case "rating" -> "Rating";
            default -> "总榜";
        };
    }

    private static String tier(int rating) {
        if (rating < 1200) return "newbie";
        if (rating < 1400) return "pupil";
        if (rating < 1600) return "specialist";
        if (rating < 1900) return "expert";
        return "master";
    }

    /** 指定用户的 Rating 变化记录（公开竞技数据，个人主页走势图/表用） */
    @GetMapping("/api/users/{id}/rating-records")
    public ApiResponse<List<Map<String, Object>>> userRatingRecords(@PathVariable("id") Long userId) {
        List<RatingRecordEntity> recs = ratingRecordMapper.selectList(Wrappers.lambdaQuery(RatingRecordEntity.class)
                .eq(RatingRecordEntity::getUserId, userId)
                .orderByAsc(RatingRecordEntity::getSettledAt));
        List<Map<String, Object>> rows = new ArrayList<>();
        for (RatingRecordEntity r : recs) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", r.getId());
            m.put("contestId", r.getContestId());
            m.put("rankInContest", r.getRankInContest());
            m.put("delta", r.getDelta());
            m.put("after", r.getRatingAfter());
            m.put("settledAt", r.getSettledAt() == null ? null : r.getSettledAt().toString());
            rows.add(m);
        }
        return ApiResponse.ok(rows);
    }
}
