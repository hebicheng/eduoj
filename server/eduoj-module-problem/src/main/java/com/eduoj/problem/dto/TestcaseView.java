package com.eduoj.problem.dto;

import com.eduoj.problem.entity.TestcaseEntity;
import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.Builder;
import lombok.Data;

import java.time.OffsetDateTime;
import java.util.Collections;
import java.util.List;
import java.util.Map;

/** testcase 元数据视图，包含 mate.json 中解析出的条目列表和 checker 配置 */
@Data
@Builder
public class TestcaseView {
    private String id;
    private String uploadedBy;
    private int caseCount;
    private long totalBytes;
    private Integer boundProblemId;
    private OffsetDateTime uploadedAt;
    /** mate.json → testcases[] 解析后的条目（前端列表展示和配置用） */
    private List<TestcaseEntry> entries;
    /** mate.json → checker */
    private Map<String, Object> checker;

    @Data
    @Builder
    public static class TestcaseEntry {
        private int index;
        private String inputFile;
        private String outputFile;
        /** hidden=true 时才是不公开样例；用 isSample 对前端更自然 */
        @JsonProperty("isSample")
        private boolean isSample;
        private Integer score;
        private Integer subtaskIndex;
    }

    @SuppressWarnings("unchecked")
    public static TestcaseView from(TestcaseEntity e) {
        List<TestcaseEntry> entries = Collections.emptyList();
        Map<String, Object> checker = Collections.emptyMap();
        Map<String, Object> mate = e.getMateJson();
        if (mate != null) {
            if (mate.get("testcases") instanceof List<?> tcs) {
                entries = tcs.stream().map(tc -> {
                    if (tc instanceof Map<?, ?> m) {
                        boolean hidden = Boolean.TRUE.equals(m.get("hidden"));
                        return TestcaseEntry.builder()
                                .index(((Number) m.get("index")).intValue())
                                .inputFile((String) m.get("inputFile"))
                                .outputFile((String) m.get("outputFile"))
                                .isSample(!hidden)
                                .score(m.get("score") instanceof Number s ? s.intValue() : null)
                                .subtaskIndex(m.get("subtaskIndex") instanceof Number si ? si.intValue() : null)
                                .build();
                    }
                    return null;
                }).filter(x -> x != null).toList();
            }
            if (mate.get("checker") instanceof Map<?, ?> ch) {
                checker = (Map<String, Object>) ch;
            }
        }
        return TestcaseView.builder()
                .id(e.getId())
                .uploadedBy(e.getUploadedBy() == null ? null : String.valueOf(e.getUploadedBy()))
                .caseCount(e.getCaseCount() == null ? 0 : e.getCaseCount())
                .totalBytes(e.getTotalBytes() == null ? 0L : e.getTotalBytes())
                .boundProblemId(e.getBoundProblemId())
                .uploadedAt(e.getUploadedAt())
                .entries(entries)
                .checker(checker)
                .build();
    }
}
