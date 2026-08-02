package com.eduoj.problem.dto;

import lombok.Builder;
import lombok.Data;

import java.util.List;

@Data
@Builder
public class ProblemBankProgressView {
    private double percent;
    private int solved;
    private int total;
    private DifficultyProgress byDifficulty;
    private StreakProgress streak;
    private List<KnowledgeProgress> byKnowledge;

    @Data
    @Builder
    public static class DifficultyProgress {
        private DifficultyBucket easy;
        private DifficultyBucket mid;
        private DifficultyBucket hard;
    }

    @Data
    @Builder
    public static class DifficultyBucket {
        private int solved;
        private int total;
    }

    @Data
    @Builder
    public static class StreakProgress {
        private int days;
        private List<Integer> cells;
    }

    @Data
    @Builder
    public static class KnowledgeProgress {
        private String tag;
        private int solved;
        private int total;
    }
}
