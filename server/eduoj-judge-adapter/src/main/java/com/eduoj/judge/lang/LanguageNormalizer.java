package com.eduoj.judge.lang;

/**
 * 语言 key 归一化。
 * <p>
 * 将 OJ Backend / 历史客户端使用的语言 key 映射为 oj-judger 的语言 key。
 * 旧版客户端使用 "c"/"cpp"/"java"/"python"，历史数据可能残留 "java17"，
 * oj-judger 使用 "c"/"cpp17"/"java21"/"python3"/"go"。
 * 未知 key（含已是 oj-judger 格式的 key，如 cpp17/go/java21）原样透传。
 */
public final class LanguageNormalizer {

    private LanguageNormalizer() {
    }

    public static String normalize(String lang) {
        if (lang == null) return "cpp17";
        return switch (lang) {
            case "c" -> "c";
            case "cpp" -> "cpp17";
            case "java" -> "java21";
            case "python" -> "python3";
            default -> lang;
        };
    }
}
