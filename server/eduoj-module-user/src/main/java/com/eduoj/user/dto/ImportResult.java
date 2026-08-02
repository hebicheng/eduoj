package com.eduoj.user.dto;

import java.util.List;

/**
 * 批量导入结果：逐行独立执行，成功与失败分别收集，失败行附行号与原因。
 * 允许部分成功（个别重复/非法行不影响其余行入库），前端展示失败明细供修正后重导。
 */
public record ImportResult(List<UserView> success, List<Failure> failures) {

    public int successCount() {
        return success == null ? 0 : success.size();
    }

    public int failCount() {
        return failures == null ? 0 : failures.size();
    }

    public record Failure(int line, String name, String reason) {
    }
}
