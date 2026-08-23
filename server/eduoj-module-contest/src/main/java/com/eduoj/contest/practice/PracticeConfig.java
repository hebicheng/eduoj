package com.eduoj.contest.practice;

import com.eduoj.contest.entity.ContestEntity;

import java.util.Map;

/**
 * 练习 competitiveConfig 读写约定（docs/23 §3.2）。
 *
 * <p>interaction 结构镜像比赛 CompetitiveConfig.interaction（clarificationEnabled /
 * problemDiscussionEnabled / showOthersCodeAfterEnd），逐字照搬默认值语义。
 */
final class PracticeConfig {

    private static final String INTERACTION = "interaction";

    private PracticeConfig() {}

    /** 读取 interaction.<key> 配置；无配置时返回 defaultValue（与比赛 ContestCompetitiveConfig 语义一致）。 */
    static boolean interactionEnabled(ContestEntity practice, String key, boolean defaultValue) {
        Map<String, Object> config = practice == null ? null : practice.getCompetitiveConfig();
        if (config == null) return defaultValue;
        Object raw = config.get(INTERACTION);
        if (raw instanceof Map<?, ?> interaction && interaction.containsKey(key)) {
            return booleanValue(interaction.get(key), defaultValue);
        }
        return defaultValue;
    }

    private static boolean booleanValue(Object raw, boolean defaultValue) {
        if (raw == null) return defaultValue;
        if (raw instanceof Boolean b) return b;
        return Boolean.parseBoolean(String.valueOf(raw));
    }
}
