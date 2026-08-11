package com.eduoj.contest.dto;

import lombok.Builder;

@Builder
public record ContestProblemListItemView(
        String label, String problemId, String title, String aliasTitle,
        boolean released, Integer score, Integer weight,
        int submissionCount, int attemptedUserCount, int acceptedUserCount, int acceptedRate,
        String firstAcceptedAt,
        String myStatus, int mySubmissionCount, Integer myBestScore, String myLastVerdict, String mySolvedAt,
        boolean myHasHiddenSubmission
) {}
