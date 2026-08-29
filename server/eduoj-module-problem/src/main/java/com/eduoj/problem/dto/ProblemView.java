package com.eduoj.problem.dto;

import com.eduoj.judge.lang.LanguageCatalog;
import com.eduoj.judge.lang.LanguageNormalizer;
import com.eduoj.problem.entity.ProblemEntity;
import lombok.Builder;
import lombok.Data;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 题目视图,字段对齐前端 web/src/shared/types/domain.ts 的 Problem。
 * acceptance 为百分比数字(52.3 表示 52.3%,与现有前端一致)。
 * solved/tried 为个人化字段,依赖提交记录(02 模块),P1 暂返回 null。
 */
@Data
@Builder
public class ProblemView {
    /** 题目业务 ID 字符串(前端展示直接用这个,已带 "P" 前缀). */
    private String id;
    /** 题目原始整数 ID(用于 URL 路径传参,避免 "P1002" 转 Integer 失败). */
    private Integer idInt;
    private String title;
    private String type;
    private String difficulty;
    private String kind;
    private String ownerType;
    private String ownerId;
    private String ownerUsername;
    private String ownerRealName;
    private String assetScope;
    private String status;
    private String reviewStatus;
    private String visibility;
    private String creatorId;
    private String courseId;
    private Integer originProblemId;
    private String sourceContextType;
    private String sourceContextId;
    /** context 题来源展示：原比赛/课程活动标题；课程题附带跳转所需 courseId/assignmentId（由列表接口批量补充） */
    private String sourceTitle;
    private String sourceCourseId;
    private String sourceAssignmentId;
    private Integer referenceCount;
    private List<String> tags;
    private String source;
    private double acceptance;
    private int submissions;
    private Boolean solved;
    private Boolean tried;
    /** 当前用户是否已收藏 */
    private Boolean favorited;
    private String statement;
    private String inputDescription;
    private String outputDescription;
    private String sampleInput;
    private String sampleOutput;
    /** 题号/排序键(字符串):公共题库="" 表示按 id 排序;比赛/作业/考试填 A/B/C/D. */
    private String displayIndex;
    /** 多组样例 [{input, output, explanation?}]，优先于旧单字段 */
    private java.util.List<java.util.Map<String, Object>> samples;
    /** 数据范围 / 约束提示（可选） */
    private String constraints;
    /** judgeConfig 里的 allowedLanguages */
    private java.util.List<String> allowedLanguages;
    /** judgeConfig 里的 hints: [{title, body}] */
    private java.util.List<java.util.Map<String, Object>> hints;
    /** judgeConfig 判题器类型: standard / strict / spj */
    private String checkerType;
    /** judgeConfig 判题策略 */
    private String stopOnFirstFailure;
    private String reportMode;
    private String spjCode;
    /** judgeConfig 函数题模板: {"cpp17": {"skeleton":"...","wrapper":"..."}} */
    private java.util.Map<String, Object> functionTemplates;
    /** judgeConfig 填空题配置: {answer, caseSensitive, trimWhitespace} */
    private java.util.Map<String, Object> blankConfig;
    private int timeLimitMs;
    private int memoryLimitMb;
    private int testcaseVersion;
    private String practiceMode;
    private Integer blankScore;                   // 填空题满分（仅 type='blank'，默认 100）
    private String testcaseId;                    // 绑定的 testcase ID（null=未绑定）

    public static ProblemView from(ProblemEntity p) {
        return from(p, null, null);
    }

    /**
     * 列表页用：附加用户个人状态（solved / tried）。
     * solved=true 表示该用户在该题上有 AC 提交；tried=true 表示有任何终态提交。
     * 未登录或无需个人化时传 null，字段返回 null（保持向后兼容）。
     */
    public static ProblemView from(ProblemEntity p, Boolean solved, Boolean tried) {
        int sub = p.getSubmissionCount() == null ? 0 : p.getSubmissionCount();
        int ac = p.getAcceptedCount() == null ? 0 : p.getAcceptedCount();
        double acceptance = sub == 0 ? 0 : Math.round(ac * 1000.0 / sub) / 10.0;
        // id: Integer(1000) → 前端展示 "P1000"
        String idStr = p.getId() == null ? null : ("P" + p.getId());
        // displayIndex 只表示教师显式配置的展示序号，不再回填为 P{id}。
        String di = normalizeDisplayIndex(p);
        return ProblemView.builder()
                .id(idStr)
                .idInt(p.getId())
                .displayIndex(di)
                .title(p.getTitle())
                .type(p.getType())
                .difficulty(p.getDifficulty())
                .kind(p.getKind())
                .ownerType(p.getOwnerType())
                .ownerId(p.getOwnerId() == null ? null : String.valueOf(p.getOwnerId()))
                .assetScope(p.getAssetScope())
                .status(p.getStatus())
                .reviewStatus(p.getReviewStatus())
                .visibility(p.getVisibility())
                .creatorId(p.getCreatorId() == null ? null : String.valueOf(p.getCreatorId()))
                .courseId(p.getCourseId())
                .originProblemId(p.getOriginProblemId())
                .sourceContextType(p.getSourceContextType())
                .sourceContextId(p.getSourceContextId())
                .referenceCount(p.getReferenceCount() == null ? 0 : p.getReferenceCount())
                .tags(List.of())  // 标签由 Service 按视角 join（decorateTags）：作者完整 / 他人仅 approved
                .source(p.getSource())
                .acceptance(acceptance)
                .submissions(sub)
                .solved(solved)
                .tried(tried)
                .statement(p.getStatement())
                .inputDescription(p.getInputDescription())
                .outputDescription(p.getOutputDescription())
                .sampleInput(p.getSampleInput())
                .sampleOutput(p.getSampleOutput())
                .samples(p.getSamples())
                .constraints(p.getConstraints())
                .allowedLanguages(allowedLanguagesFrom(p))
                .hints(p.getHints() == null ? java.util.Collections.emptyList() : p.getHints())
                .checkerType(strFromJc(p, "checkerType", "standard"))
                .stopOnFirstFailure(strFromJc(p, "stopOnFirstFailure", "inherit"))
                .reportMode(strFromJc(p, "reportMode", "inherit"))
                .spjCode(spjCodeFrom(p))
                .functionTemplates(mapFromJc(p, "functionTemplates"))
                .blankConfig(mapFromJc(p, "blankConfig"))
                .timeLimitMs(p.getTimeLimitMs() == null ? 1000 : p.getTimeLimitMs())
                .memoryLimitMb(p.getMemoryLimitMb() == null ? 256 : p.getMemoryLimitMb())
                .testcaseVersion(p.getTestcaseVersion() == null ? 1 : p.getTestcaseVersion())
                .practiceMode(p.getPracticeMode())
                .blankScore(p.getBlankScore() == null ? 100 : p.getBlankScore())
                .testcaseId(p.getTestcaseId())
                .build();
    }

    @SuppressWarnings("unchecked")
    private static List<String> allowedLanguagesFrom(ProblemEntity p) {
        Map<String, Object> jc = p.getJudgeConfig();
        if (jc != null && jc.get("allowedLanguages") instanceof List<?> l) {
            // 归一化：统一 key 下发前端
            return l.stream().map(String::valueOf).map(LanguageNormalizer::normalize).distinct().toList();
        }
        return LanguageCatalog.keys();
    }

    private static String strFromJc(ProblemEntity p, String key, String def) {
        Map<String, Object> jc = p.getJudgeConfig();
        if (jc != null && jc.get(key) instanceof String s) return s;
        return def;
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> mapFromJc(ProblemEntity p, String key) {
        Map<String, Object> jc = p.getJudgeConfig();
        if (jc != null && jc.get(key) instanceof Map<?, ?> m) return (Map<String, Object>) m;
        return Collections.emptyMap();
    }

    private static String spjCodeFrom(ProblemEntity p) {
        Map<String, Object> jc = p.getJudgeConfig();
        if (jc != null && jc.get("spj") instanceof Map<?, ?> spj) {
            Object code = spj.get("sourceCode");
            return code instanceof String s ? s : "";
        }
        return "";
    }

    private static String normalizeDisplayIndex(ProblemEntity p) {
        String di = p.getDisplayIndex();
        if (di == null || di.isBlank() || p.getId() == null) return "";
        String trimmed = di.trim();
        String numericId = String.valueOf(p.getId());
        String publicCode = "P" + p.getId();
        if (trimmed.equalsIgnoreCase(publicCode) || trimmed.equals(numericId)) {
            return "";
        }
        return trimmed;
    }

    /**
     * 列表视图（题库/收藏/比赛/作业题目选择器）：仅元数据，剥离题面与判题机密字段。
     * 用于列表接口，避免匿名/普通用户从列表拖回完整题面与答案类数据。
     */
    public static ProblemView fromList(ProblemEntity p, Boolean solved, Boolean tried) {
        return fromList(p, solved, tried, false);
    }

    /**
     * withTestcaseId=true 时保留绑定的 testcaseId（管理端列表"下载样例"需要）。
     * 下载接口自身有权限校验（超管/上传者/绑定题 owner），公开列表仍剥离。
     */
    public static ProblemView fromList(ProblemEntity p, Boolean solved, Boolean tried, boolean withTestcaseId) {
        ProblemView v = from(p, solved, tried);
        v.setStatement(null);
        v.setInputDescription(null);
        v.setOutputDescription(null);
        v.setSampleInput(null);
        v.setSampleOutput(null);
        v.setSamples(null);
        v.setConstraints(null);
        v.setAllowedLanguages(null);
        v.setHints(null);
        v.setCheckerType(null);
        v.setStopOnFirstFailure(null);
        v.setReportMode(null);
        v.setSpjCode(null);
        v.setFunctionTemplates(null);
        v.setBlankConfig(null);
        if (!withTestcaseId) {
            v.setTestcaseId(null);
        }
        return v;
    }

    /**
     * 用户面详情/做题视图：保留题面展示所需字段，剥离判题机密
     * （SPJ 源码、填空题答案、判题拼接代码 wrapperPre/Post、测试数据 id）。
     * 仅拥有者/超管/审核等管理场景使用完整 {@link #from(ProblemEntity)}。
     */
    public static ProblemView fromPublic(ProblemEntity p, Boolean solved, Boolean tried) {
        ProblemView v = from(p, solved, tried);
        v.setSpjCode(null);
        v.setFunctionTemplates(publicFunctionTemplates(v.getFunctionTemplates()));
        v.setBlankConfig(publicBlankConfig(v.getBlankConfig()));
        v.setTestcaseId(null);
        return v;
    }

    /** 函数题模板仅保留 skeleton（判题拼接代码 wrapperPre/wrapperPost 属判题机密，仅编辑页可见） */
    private static Map<String, Object> publicFunctionTemplates(Map<String, Object> templates) {
        if (templates == null || templates.isEmpty()) return Collections.emptyMap();
        Map<String, Object> out = new LinkedHashMap<>();
        for (Map.Entry<String, Object> e : templates.entrySet()) {
            if (e.getValue() instanceof Map<?, ?> lang && lang.get("skeleton") != null) {
                out.put(e.getKey(), Map.of("skeleton", lang.get("skeleton")));
            }
        }
        return out;
    }

    /** 填空题配置去掉 answer（参考答案），保留判题策略字段 */
    private static Map<String, Object> publicBlankConfig(Map<String, Object> blank) {
        if (blank == null || blank.isEmpty()) return Collections.emptyMap();
        Map<String, Object> out = new LinkedHashMap<>(blank);
        out.remove("answer");
        return out;
    }
}
