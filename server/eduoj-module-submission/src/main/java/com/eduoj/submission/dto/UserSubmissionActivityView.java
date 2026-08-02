package com.eduoj.submission.dto;

public record UserSubmissionActivityView(String dayLabel,
                                         String date,
                                         int count,
                                         int percent) {
}
