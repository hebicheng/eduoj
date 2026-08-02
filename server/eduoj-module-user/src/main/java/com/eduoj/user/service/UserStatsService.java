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

    public UserStatsView getMyStats(Long userId) {
        UserEntity user = authService.requireUser(userId);
        int totalSubmissions = defaultZero(userStatsMapper.countFormalSubmissions(userId));
        int acceptedSubmissions = defaultZero(userStatsMapper.countAcceptedFormalSubmissions(userId));
        int monthlySubmissions = defaultZero(userStatsMapper.countCurrentMonthFormalSubmissions(userId));
        int contestCount = defaultZero(userStatsMapper.countJoinedContests(userId));
        int triedCount = defaultZero(userStatsMapper.countPublicTriedProblems(userId));
        int solvedCount = defaultZero(userStatsMapper.countPublicSolvedProblems(userId));
        UserStatsView.SolvedByDiff solvedByDiff = solvedByDiff(userId);
        List<UserActivityPointView> activity = getMyActivityHeatmap(userId);
        int currentStreak = computeCurrentStreak(activity);
        int longestStreak = computeLongestStreak(activity);
        ActivityYearSummary yearSummary = summarizePastYear(activity);
        double acceptanceRate = totalSubmissions == 0 ? 0 : Math.round((acceptedSubmissions * 1000.0) / totalSubmissions) / 10.0;

        return UserStatsView.builder()
                .solvedCount(solvedCount)
                .triedCount(triedCount)
                .totalSubmissions(totalSubmissions)
                .acceptanceRate(acceptanceRate)
                .currentStreak(currentStreak)
                .longestStreak(longestStreak)
                .contestCount(contestCount)
                .rating(defaultZero(user.getRating()))
                .rank(defaultZero(userStatsMapper.selectRankByRating(user.getRating())))
                .solvedByDiff(solvedByDiff)
                .monthlySubmissions(monthlySubmissions)
                .yearlySubmissions(yearSummary.totalSubmissions())
                .activeDaysPastYear(yearSummary.activeDays())
                .peakDailySubmissionsPastYear(yearSummary.peakDailySubmissions())
                .build();
    }

    public List<UserActivityPointView> getMyActivityHeatmap(Long userId) {
        authService.requireUser(userId);
        return userStatsMapper.selectDailyActivity(userId).stream()
                .map(row -> new UserActivityPointView(toLocalDate(row.get("activityDate")), intVal(row.get("count"))))
                .filter(item -> item.date() != null)
                .toList();
    }

    public List<UserTopicMasteryView> getMyTopicMastery(Long userId) {
        authService.requireUser(userId);
        return userStatsMapper.selectTopicMastery(userId).stream()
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
                default -> mid = count;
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
