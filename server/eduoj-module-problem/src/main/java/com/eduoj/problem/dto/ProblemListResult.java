package com.eduoj.problem.dto;

import java.util.List;
import java.util.Map;

public record ProblemListResult(List<ProblemView> items,
                                long pageNo,
                                long pageSize,
                                long total,
                                Map<String, Object> meta) {
}
