package com.eduoj.problem.service;

import com.eduoj.problem.entity.ProblemEntity;
import com.eduoj.problem.entity.TestcaseEntity;
import com.eduoj.problem.mapper.ProblemMapper;
import com.eduoj.problem.mapper.TestcaseMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.sql.Types;
import java.util.List;
import java.util.Map;

@Service
@RequiredArgsConstructor
public class ContestProblemScoreSyncService {

    private final ProblemMapper problemMapper;
    private final TestcaseMapper testcaseMapper;
    private final JdbcTemplate jdbcTemplate;

    public void syncByProblemId(Integer problemId) {
        if (problemId == null) return;
        ProblemEntity problem = problemMapper.selectById(problemId);
        if (problem == null) return;
        syncByProblem(problem);
    }

    public void syncByProblem(ProblemEntity problem) {
        if (problem == null || problem.getId() == null) return;
        Integer score = deriveScore(problem);
        jdbcTemplate.update(connection -> {
            var ps = connection.prepareStatement(
                    "update context_problems set score = ?, updated_at = now() where context_type in ('contest', 'practice') and problem_id = ?");
            if (score == null) ps.setNull(1, Types.INTEGER);
            else ps.setInt(1, score);
            ps.setInt(2, problem.getId());
            return ps;
        });
    }

    public Integer deriveScore(ProblemEntity problem) {
        if (problem == null) return null;
        if ("blank".equalsIgnoreCase(problem.getType())) {
            return problem.getBlankScore() == null ? 100 : problem.getBlankScore();
        }
        String testcaseId = problem.getTestcaseId();
        if (testcaseId == null || testcaseId.isBlank()) return null;
        TestcaseEntity testcase = testcaseMapper.selectById(testcaseId);
        if (testcase == null) return null;
        return deriveScoreFromTestcase(testcase);
    }

    @SuppressWarnings("unchecked")
    private Integer deriveScoreFromTestcase(TestcaseEntity testcase) {
        Map<String, Object> mate = testcase.getMateJson();
        if (mate == null) return null;
        Object rawCases = mate.get("testcases");
        if (!(rawCases instanceof List<?> cases)) return null;
        int total = 0;
        boolean hasScore = false;
        for (Object rawCase : cases) {
            if (!(rawCase instanceof Map<?, ?> entry)) continue;
            Object rawScore = entry.get("score");
            if (rawScore instanceof Number number) {
                total += number.intValue();
                hasScore = true;
            }
        }
        return hasScore ? total : null;
    }
}
