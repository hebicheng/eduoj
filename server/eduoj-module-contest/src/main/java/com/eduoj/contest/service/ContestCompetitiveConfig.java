package com.eduoj.contest.service;

import com.eduoj.contest.entity.ContestEntity;

import java.util.LinkedHashMap;
import java.util.Map;

/** 比赛 competitive_config 的交互配置读写约定。 */
final class ContestCompetitiveConfig {

    private static final String INTERACTION = "interaction";
    private static final String OI_SCORING = "oiScoring";

    private ContestCompetitiveConfig() {
    }

    static Map<String, Object> normalize(Map<?, ?> raw) {
        Map<String, Object> config = copy(raw);
        Map<String, Object> interaction = config.get(INTERACTION) instanceof Map<?, ?> value
                ? copy(value)
                : new LinkedHashMap<>();

        interaction.putIfAbsent("clarificationEnabled", booleanValue(config.get("discussionEnabled"), true));
        interaction.putIfAbsent("problemDiscussionEnabled", false);
        interaction.putIfAbsent("showOthersCodeAfterEnd", booleanValue(config.get("showOthersCodeAfterEnd"), false));
        config.put(INTERACTION, interaction);
        config.remove("discussionEnabled");
        config.remove("showOthersCodeAfterEnd");
        config.putIfAbsent(OI_SCORING, "best_total");
        return config;
    }

    static String oiScoring(ContestEntity contest) {
        Map<String, Object> config = contest == null ? null : contest.getCompetitiveConfig();
        if (config == null) return "best_total";
        Object raw = config.get(OI_SCORING);
        return raw == null ? "best_total" : String.valueOf(raw);
    }

    static boolean interactionEnabled(ContestEntity contest, String key, boolean defaultValue) {
        Map<String, Object> config = contest == null ? null : contest.getCompetitiveConfig();
        if (config == null) return defaultValue;
        Object raw = config.get(INTERACTION);
        if (raw instanceof Map<?, ?> interaction && interaction.containsKey(key)) {
            return booleanValue(interaction.get(key), defaultValue);
        }
        if ("clarificationEnabled".equals(key) && config.containsKey("discussionEnabled")) {
            return booleanValue(config.get("discussionEnabled"), defaultValue);
        }
        if ("showOthersCodeAfterEnd".equals(key) && config.containsKey("showOthersCodeAfterEnd")) {
            return booleanValue(config.get("showOthersCodeAfterEnd"), defaultValue);
        }
        return defaultValue;
    }

    private static Map<String, Object> copy(Map<?, ?> raw) {
        Map<String, Object> result = new LinkedHashMap<>();
        if (raw == null) return result;
        for (Map.Entry<?, ?> entry : raw.entrySet()) {
            if (entry.getKey() != null) result.put(String.valueOf(entry.getKey()), entry.getValue());
        }
        return result;
    }

    private static boolean booleanValue(Object raw, boolean defaultValue) {
        if (raw == null) return defaultValue;
        if (raw instanceof Boolean value) return value;
        return Boolean.parseBoolean(String.valueOf(raw));
    }
}
