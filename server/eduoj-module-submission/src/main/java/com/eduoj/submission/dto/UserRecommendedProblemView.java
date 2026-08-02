package com.eduoj.submission.dto;

public record UserRecommendedProblemView(String id,
                                         String title,
                                         String difficulty,
                                         String tag,
                                         double acceptance) {
}
