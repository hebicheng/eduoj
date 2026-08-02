package com.eduoj.contest.web;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.eduoj.common.api.ApiResponse;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.contest.entity.RatingRecordEntity;
import com.eduoj.contest.mapper.RatingRecordMapper;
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
import java.util.stream.Collectors;

@RestController
@RequiredArgsConstructor
public class RankingController {

    private final UserMapper userMapper;
    private final RatingRecordMapper ratingRecordMapper;

    @GetMapping("/api/ranking")
    public ApiResponse<Map<String, Object>> ranking(@AuthenticationPrincipal AuthPrincipal me,
                                                    @RequestParam(name = "scope", defaultValue = "global") String scope,
                                                    @RequestParam(name = "period", defaultValue = "all") String period,
                                                    @RequestParam(name = "sort", defaultValue = "rating") String sort,
                                                    @RequestParam(name = "limit", defaultValue = "50") int limit) {
        String scopeKey = scope == null ? "global" : scope.trim().toLowerCase(Locale.ROOT);
        String periodKey = period == null ? "all" : period.trim().toLowerCase(Locale.ROOT);
        String sortKey = sort == null ? "rating" : sort.trim().toLowerCase(Locale.ROOT);
        int lim = Math.max(1, Math.min(limit, 200));

        List<UserEntity> users = userMapper.selectList(Wrappers.lambdaQuery(UserEntity.class)
                .eq(UserEntity::getStatus, "active"));
        Long meId = me == null ? null : me.userId();
        UserEntity meUser = meId == null ? null : userMapper.selectById(meId);

        // scope filter (class/course/school/global). course 依赖课程模块成员表，当前先按 class/department 近似。
        if ("class".equals(scopeKey) && meUser != null && meUser.getClassName() != null && !meUser.getClassName().isBlank()) {
            String className = meUser.getClassName();
            users = users.stream().filter(u -> className.equals(u.getClassName())).toList();
        } else if ("course".equals(scopeKey) && meUser != null && meUser.getClassName() != null) {
            // 近似：同学号班级
            String className = meUser.getClassName();
            users = users.stream().filter(u -> className.equals(u.getClassName())).toList();
        } else if ("school".equals(scopeKey)) {
            users = users.stream().filter(u -> u.getRoles() == null || u.getRoles().stream().anyMatch(r -> "USER".equalsIgnoreCase(r) || "user".equalsIgnoreCase(r))
                    || (u.getStudentNo() != null && !u.getStudentNo().isBlank())
                    || (u.getClassName() != null && !u.getClassName().isBlank())).toList();
        }

        OffsetDateTime periodStart = null;
        if ("week".equals(periodKey)) periodStart = OffsetDateTime.now().minusDays(7);
        if ("month".equals(periodKey)) periodStart = OffsetDateTime.now().minusDays(30);

        Map<Long, Integer> periodDelta = new HashMap<>();
        Map<Long, Integer> recentDelta = new HashMap<>();
        {
            // 近期趋势：最近 30 天 delta 汇总（总榜趋势列）
            OffsetDateTime recentStart = OffsetDateTime.now().minusDays(30);
            List<RatingRecordEntity> recentRecs = ratingRecordMapper.selectList(Wrappers.lambdaQuery(RatingRecordEntity.class)
                    .ge(RatingRecordEntity::getSettledAt, recentStart));
            for (RatingRecordEntity rec : recentRecs) {
                if (rec.getUserId() == null) continue;
                recentDelta.merge(rec.getUserId(), rec.getDelta() == null ? 0 : rec.getDelta(), Integer::sum);
            }
        }
        if (periodStart != null) {
            List<RatingRecordEntity> recs = ratingRecordMapper.selectList(Wrappers.lambdaQuery(RatingRecordEntity.class)
                    .ge(RatingRecordEntity::getSettledAt, periodStart));
            for (RatingRecordEntity rec : recs) {
                if (rec.getUserId() == null) continue;
                periodDelta.merge(rec.getUserId(), rec.getDelta() == null ? 0 : rec.getDelta(), Integer::sum);
            }
        }

        record Row(UserEntity user, int score, int solved, int delta) {}
        List<Row> rows = new ArrayList<>();
        for (UserEntity u : users) {
            int rating = u.getRating() == null ? 1500 : u.getRating();
            int solved = u.getSolved() == null ? 0 : u.getSolved();
            // 总榜趋势用近 30 天；周/月榜用周期 delta
            int delta = "all".equals(periodKey)
                    ? recentDelta.getOrDefault(u.getId(), 0)
                    : periodDelta.getOrDefault(u.getId(), 0);
            int score;
            if ("solved".equals(sortKey)) {
                score = "all".equals(periodKey) ? solved : Math.max(0, solved); // 周期 solved 暂无增量表，退化为总通过
            } else {
                score = "all".equals(periodKey) ? rating : delta;
            }
            rows.add(new Row(u, score, solved, delta));
        }
        rows.sort(Comparator.comparingInt((Row r) -> r.score).reversed()
                .thenComparing(r -> r.user.getId()));

        List<Map<String, Object>> list = new ArrayList<>();
        int rank = 0;
        Map<String, Object> myPosition = null;
        for (Row r : rows) {
            rank += 1;
            if (rank > lim && (meId == null || !Objects.equals(r.user.getId(), meId))) continue;
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("rank", rank);
            item.put("userId", String.valueOf(r.user.getId()));
            item.put("username", r.user.getUsername());
            item.put("realName", r.user.getRealName());
            item.put("avatarText", r.user.getAvatarText());
            item.put("className", r.user.getClassName());
            item.put("department", r.user.getDepartment());
            item.put("rating", r.user.getRating() == null ? 1500 : r.user.getRating());
            item.put("solved", r.solved);
            item.put("delta", r.delta);
            item.put("score", r.score);
            item.put("tier", tier(r.user.getRating() == null ? 1500 : r.user.getRating()));
            if (rank <= lim) list.add(item);
            if (meId != null && Objects.equals(r.user.getId(), meId)) {
                myPosition = new LinkedHashMap<>(item);
                int gap = 0;
                if (rank > 1) {
                    Row prev = rows.get(rank - 2);
                    gap = Math.max(0, prev.score - r.score);
                }
                myPosition.put("gapToPrev", gap);
                myPosition.put("hint", gap == 0 ? "你已位于前列" : ("距上一名还差 " + gap + ("solved".equals(sortKey) ? " 题" : " Rating")));
            }
            if (rank >= lim && myPosition != null) break;
        }

        List<Map<String, Object>> podium = list.stream().limit(3).toList();
        List<Map<String, Object>> weeklyMovers = list.stream()
                .sorted(Comparator.comparingInt((Map<String, Object> m) -> ((Number) m.getOrDefault("delta", 0)).intValue()).reversed())
                .limit(3)
                .toList();

        Map<String, Object> meta = new LinkedHashMap<>();
        meta.put("scope", scopeKey);
        meta.put("period", periodKey);
        meta.put("sort", sortKey);
        meta.put("scopeLabel", scopeLabel(scopeKey, meUser));
        meta.put("memberCount", users.size());
        meta.put("updatedAt", OffsetDateTime.now().toString());

        Map<String, Object> data = new LinkedHashMap<>();
        data.put("meta", meta);
        data.put("rows", list);
        data.put("podium", podium);
        data.put("myPosition", myPosition);
        data.put("weeklyMovers", weeklyMovers);
        return ApiResponse.ok(data);
    }

    @GetMapping("/api/users/{id}/rating-records")
    public ApiResponse<List<Map<String, Object>>> ratingRecords(@PathVariable("id") String id) {
        Long userId;
        try {
            userId = Long.parseLong(id);
        } catch (Exception ex) {
            return ApiResponse.ok(List.of());
        }
        List<RatingRecordEntity> recs = ratingRecordMapper.selectList(Wrappers.lambdaQuery(RatingRecordEntity.class)
                .eq(RatingRecordEntity::getUserId, userId)
                .orderByDesc(RatingRecordEntity::getSettledAt)
                .last("limit 100"));
        List<Map<String, Object>> out = recs.stream().map(rec -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", rec.getId());
            m.put("userId", String.valueOf(rec.getUserId()));
            m.put("contestId", rec.getContestId());
            m.put("before", rec.getRatingBefore());
            m.put("after", rec.getRatingAfter());
            m.put("delta", rec.getDelta());
            m.put("rankInContest", rec.getRankInContest());
            m.put("settledAt", rec.getSettledAt() == null ? null : rec.getSettledAt().toString());
            return m;
        }).collect(Collectors.toList());
        return ApiResponse.ok(out);
    }

    private static String scopeLabel(String scope, UserEntity me) {
        return switch (scope) {
            case "class" -> me != null && me.getClassName() != null ? me.getClassName() : "班级";
            case "course" -> "课程";
            case "school" -> "全校";
            default -> "全球 Rating";
        };
    }

    private static String tier(int rating) {
        if (rating < 1200) return "newbie";
        if (rating < 1400) return "pupil";
        if (rating < 1600) return "specialist";
        if (rating < 1900) return "expert";
        return "master";
    }
}
