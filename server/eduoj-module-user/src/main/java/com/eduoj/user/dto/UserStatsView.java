package com.eduoj.user.dto;

import lombok.Builder;
import lombok.Data;

@Data
@Builder
public class UserStatsView {
    private int solvedCount;
    /** 提交总数（公开口径：不含课程作业/私有比赛） */
    private int totalSubmissions;
    private double acceptanceRate;
    private int currentStreak;
    private int longestStreak;
    private int contestCount;
    private int rating;
    private int rank;
    private SolvedByDiff solvedByDiff;
    private int monthlySubmissions;
    private int yearlySubmissions;
    private int activeDaysPastYear;
    private int peakDailySubmissionsPastYear;

    @Data
    @Builder
    public static class SolvedByDiff {
        private int easy;
        private int mid;
        private int hard;
    }
}
