package com.eduoj.judge.lang;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 后端语言目录（单一数据源）。
 * <p>
 * key 与 oj-judger {@code internal/oj/compiler/registry.go} 的 builtinLanguages 严格一致，
 * 新增/改名语言必须两侧同步修改，否则提交会被判题机以 "unknown language" 拒绝。
 * <p>
 * 该目录通过 {@code GET /api/languages} 下发给前端，前端不再自行硬编码语言列表；
 * displayName / monaco / compilerLabel 仅用于界面展示，判题链路只认 key。
 */
public final class LanguageCatalog {

    /**
     * 一种编程语言的对外描述。
     *
     * @param key           判题链路唯一标识（提交、判题机、题目白名单均用它）
     * @param displayName   界面展示名
     * @param monaco        Monaco 编辑器 language id
     * @param fileExtension 源文件后缀（与判题机一致，便于前端下载代码命名）
     * @param compilerLabel 编译器/解释器说明，管理端语言勾选处展示
     */
    public record Language(
            String key,
            String displayName,
            String monaco,
            String fileExtension,
            String compilerLabel) {
    }

    private static final List<Language> ALL = List.of(
            new Language("c", "C", "c", ".c", "gcc -O2 -std=c11"),
            new Language("cpp17", "C++17", "cpp", ".cpp", "g++ -O2 -std=c++17"),
            new Language("java21", "Java 21", "java", ".java", "OpenJDK 21 (javac)"),
            new Language("python3", "Python 3", "python", ".py", "CPython 3"),
            new Language("go", "Go", "go", ".go", "go build"));

    private static final Map<String, Language> BY_KEY;
    private static final List<String> KEYS;

    static {
        Map<String, Language> byKey = new LinkedHashMap<>();
        for (Language lang : ALL) {
            byKey.put(lang.key(), lang);
        }
        BY_KEY = Map.copyOf(byKey);
        KEYS = ALL.stream().map(Language::key).toList();
    }

    private LanguageCatalog() {
    }

    /** 全部语言定义（顺序即前端下拉展示顺序） */
    public static List<Language> all() {
        return ALL;
    }

    /** 全部语言 key，供题目默认白名单使用 */
    public static List<String> keys() {
        return KEYS;
    }

    /** key 是否受支持（已归一化的 key） */
    public static boolean contains(String key) {
        return BY_KEY.containsKey(key);
    }

    /** 按 key 取定义，不存在返回 null */
    public static Language get(String key) {
        return BY_KEY.get(key);
    }
}
