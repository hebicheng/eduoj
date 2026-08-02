package com.eduoj.submission.dto;

import lombok.Builder;
import lombok.Data;

@Data
@Builder
public class SubmissionSummaryView {
    private int total;
    private int accepted;
    private double acceptanceRate;
    private int today;
    private int thisMonth;
    private int pending;
}
