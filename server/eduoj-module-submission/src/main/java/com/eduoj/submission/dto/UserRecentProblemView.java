package com.eduoj.submission.dto;

import java.time.OffsetDateTime;

public record UserRecentProblemView(String problemId,
                                    String title,
                                    String difficulty,
                                    String myVerdict,
                                    OffsetDateTime submittedAt) {
}
