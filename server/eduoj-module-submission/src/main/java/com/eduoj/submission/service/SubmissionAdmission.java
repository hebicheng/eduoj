package com.eduoj.submission.service;

import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.function.Function;
import java.util.function.Supplier;

/** Serializes one user's short acceptance phase. No remote judging inside the transaction. */
@Component
@RequiredArgsConstructor
public class SubmissionAdmission {
    private final JdbcTemplate jdbc;
    private final TransactionTemplate transactions;

    public String nextId(String prefix) {
        return prefix + jdbc.queryForObject("SELECT nextval('judge_target_seq')", Long.class);
    }

    /** 与课程关闭、发布成绩的行锁互斥，状态校验到提交落库期间允许其他学生并发提交。 */
    public void lockAssignment(String type, String id) {
        if ("homework".equals(type) || "exam".equals(type)) {
            jdbc.queryForList("SELECT id FROM assignments WHERE id=? AND type=? FOR SHARE",
                    Long.class, Long.parseLong(id), type);
        } else if ("contest".equals(type)) {
            jdbc.queryForList("SELECT id FROM assignments WHERE activity_id=? FOR SHARE", Long.class, id);
        }
    }

    public Object accept(Long userId, String requestId, Function<String, Supplier<Object>> create,
                         Function<String, Object> replay) {
        if (requestId != null && !requestId.matches("[a-zA-Z0-9_-]{1,64}")) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "无效的提交请求编号");
        }
        Supplier<Object> afterCommit = transactions.execute(status -> {
            // One lock covers retries and the last available slot, including legacy clients.
            jdbc.queryForObject("SELECT pg_advisory_xact_lock(hashtextextended('submission:' || ?::text, 0))",
                    (rs, row) -> true, userId);
            if (requestId != null) {
                var ids = jdbc.queryForList("SELECT id FROM submissions WHERE user_id=? AND request_id=?",
                        String.class, userId, requestId);
                if (!ids.isEmpty()) return () -> replay.apply(ids.getFirst());
            }
            String id = nextId("S");
            Supplier<Object> result = create.apply(id);
            if (requestId != null && jdbc.update("UPDATE submissions SET request_id=? WHERE id=? AND user_id=?",
                    requestId, id, userId) != 1) throw new IllegalStateException("Missing submission row");
            return result;
        });
        return afterCommit.get();
    }
}
