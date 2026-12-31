package com.eduoj.user.service;

import com.eduoj.user.dto.UserActivityPointView;
import com.eduoj.user.dto.UserStatsView;
import com.eduoj.user.dto.UserTopicMasteryView;
import com.eduoj.user.entity.UserEntity;
import com.eduoj.user.mapper.UserStatsMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;

@Service
@RequiredArgsConstructor
public class UserStatsService {

    private final AuthService authService;
    private final UserStatsMapper userStatsMapper;

    /** 本人统计（全量口径，含课程作业等私有上下文提交） */
    public UserStatsView getMyStats(Long userId) {
        return getStats(userId, false);
    }

    /**
     * 用户统计。publicOnly=true 时（查看他人主页）：提交数/AC/月度/知识点掌握走公开刷题口径，
     * 不泄露课程作业/私有比赛；热力图/连续打卡为全量口径（用户拍板不敏感，本人与他人一致）；
     * 通过题数/难度分布/rating/排名本身即为公开口径。
     */
    public UserStatsView getStats(Long userId, boolean publicOnly) {
        UserEntity user = authService.requirePublicUser(userId);
        int totalSubmissions = defaultZero(publicOnly
                ? userStatsMapper.countPublicSubmissions(userId)
                : userStatsMapper.countFormalSubmissions(userId));
        int acceptedSubmissions = defaultZero(publicOnly
                ? userStatsMapper.countPublicAcceptedSubmissions(userId)
                : userStatsMapper.countAcceptedFormalSubmissions(userId));
        int monthlySubmissions = defaultZero(publicOnly
                ? userStatsMapper.countCurrentMonthPublicSubmissions(userId)
                : userStatsMapper.countCurrentMonthFormalSubmissions(userId));
        int contestCount = publicOnly ? 0 : defaultZero(userStatsMapper.countJoinedContests(userId));
        int solvedCount = defaultZero(userStatsMapper.countPublicSolvedProblems(userId));
        UserStatsView.SolvedByDiff solvedByDiff = solvedByDiff(userId);
        // 热力图/连续打卡/年活跃：全量口径（用户拍板不敏感，他人看到的与本人一致）
        List<UserActivityPointView> activity = getMyActivityHeatmap(userId);
        int currentStreak = computeCurrentStreak(activity);
        int longestStreak = computeLongestStreak(activity);
        ActivityYearSummary yearSummary = summarizePastYear(activity);
        double acceptanceRate = totalSubmissions == 0 ? 0 : Math.round((acceptedSubmissions * 1000.0) / totalSubmissions) / 10.0;

        return UserStatsView.builder()
                .solvedCount(solvedCount)
                .totalSubmissions(totalSubmissions)
                .acceptanceRate(acceptanceRate)
                .currentStreak(currentStreak)
                .longestStreak(longestStreak)
                .contestCount(contestCount)
                .rating(defaultZero(user.getRating()))
                .rank(defaultZero(userStatsMapper.selectRankByRating(userId, user.getRating())))
                .solvedByDiff(solvedByDiff)
                .monthlySubmissions(monthlySubmissions)
                .yearlySubmissions(yearSummary.totalSubmissions())
                .activeDaysPastYear(yearSummary.activeDays())
                .peakDailySubmissionsPastYear(yearSummary.peakDailySubmissions())
                .build();
    }

    /** 提交热度图（全量口径：热力图用户拍板不敏感，本人与他人看到一致） */
    public List<UserActivityPointView> getMyActivityHeatmap(Long userId) {
        authService.requirePublicUser(userId);
        return userStatsMapper.selectDailyActivity(userId).stream()
                .map(row -> new UserActivityPointView(toLocalDate(row.get("activityDate")), intVal(row.get("count"))))
                .filter(item -> item.date() != null)
                .toList();
    }

    /** 本人知识点掌握（全量 AC，题目限定公开题） */
    public List<UserTopicMasteryView> getMyTopicMastery(Long userId) {
        return getTopicMastery(userId, false);
    }

    /** 知识点掌握；publicOnly=true 时仅统计公开刷题提交的 AC */
    public List<UserTopicMasteryView> getTopicMastery(Long userId, boolean publicOnly) {
        authService.requirePublicUser(userId);
        return (publicOnly
                ? userStatsMapper.selectPublicTopicMastery(userId)
                : userStatsMapper.selectTopicMastery(userId)).stream()
                .map(row -> {
                    int solved = intVal(row.get("solved"));
                    int total = intVal(row.get("total"));
                    double mastery = total == 0 ? 0 : Math.round((solved * 10000.0) / total) / 100.0;
                    return new UserTopicMasteryView(String.valueOf(row.get("tag")), solved, total, mastery);
                })
                .toList();
    }

    private UserStatsView.SolvedByDiff solvedByDiff(Long userId) {
        int easy = 0, mid = 0, hard = 0;
        for (Map<String, Object> row : userStatsMapper.selectSolvedByDifficulty(userId)) {
            String difficulty = String.valueOf(row.get("difficulty"));
            int count = intVal(row.get("count"));
            switch (difficulty) {
                case "easy" -> easy = count;
                case "hard" -> hard = count;
                default -> mid += count;
            }
        }
        return UserStatsView.SolvedByDiff.builder()
                .easy(easy)
                .mid(mid)
                .hard(hard)
                .build();
    }

    private int computeCurrentStreak(List<UserActivityPointView> activity) {
        LocalDate cursor = LocalDate.now(ZoneOffset.ofHours(8));
        Map<LocalDate, Integer> byDate = activity.stream().collect(java.util.stream.Collectors.toMap(UserActivityPointView::date, UserActivityPointView::count));
        int streak = 0;
        while (byDate.getOrDefault(cursor, 0) > 0) {
            streak++;
            cursor = cursor.minusDays(1);
        }
        return streak;
    }

    private int computeLongestStreak(List<UserActivityPointView> activity) {
        if (activity.isEmpty()) return 0;
        List<LocalDate> activeDays = activity.stream()
                .filter(item -> item.count() > 0)
                .map(UserActivityPointView::date)
                .sorted()
                .toList();
        int best = 0;
        int current = 0;
        LocalDate prev = null;
        for (LocalDate day : activeDays) {
            if (prev == null || prev.plusDays(1).equals(day)) current += 1;
            else current = 1;
            if (current > best) best = current;
            prev = day;
        }
        return best;
    }

    private ActivityYearSummary summarizePastYear(List<UserActivityPointView> activity) {
        LocalDate cutoff = LocalDate.now(ZoneOffset.ofHours(8)).minusDays(364);
        int total = 0;
        int activeDays = 0;
        int peak = 0;
        for (UserActivityPointView point : activity) {
            if (point.date().isBefore(cutoff)) continue;
            total += point.count();
            if (point.count() > 0) activeDays += 1;
            if (point.count() > peak) peak = point.count();
        }
        return new ActivityYearSummary(total, activeDays, peak);
    }

    private int defaultZero(Integer value) {
        return value == null ? 0 : value;
    }

    private int intVal(Object value) {
        return value instanceof Number number ? number.intValue() : 0;
    }

    private LocalDate toLocalDate(Object value) {
        if (value instanceof LocalDate localDate) return localDate;
        if (value instanceof java.sql.Date sqlDate) return sqlDate.toLocalDate();
        if (value instanceof java.util.Date date) return date.toInstant().atOffset(ZoneOffset.ofHours(8)).toLocalDate();
        if (value instanceof String str && !str.isBlank()) return LocalDate.parse(str);
        return null;
    }

    private record ActivityYearSummary(int totalSubmissions, int activeDays, int peakDailySubmissions) {
    }
}
