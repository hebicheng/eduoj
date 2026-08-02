package com.eduoj.judge.model;

import java.util.Map;

/**
 * 语言编译/运行配置。
 * compile 和 run 模板中使用 {sourceFile} {binaryFile} 占位符。
 */
public record LanguageConfig(
        String sourceFile,      // 如 "main.c"
        String compile,         // 编译命令，如 "gcc {sourceFile} -o {binaryFile} -O2 -Wall"
        String run,             // 运行命令，如 "{binaryFile}"
        int cpuFactor,          // 相对题目时限的倍数（编译型语言 = 1，解释型更高）
        int memoryExtraMb       // 基础内存外追加 MB（如 JVM 需要额外内存）
) {
    public static final Map<String, LanguageConfig> ALL = Map.of(
            "c", new LanguageConfig(
                    "main.c",
                    "gcc {sourceFile} -o {binaryFile} -O2 -Wall -std=c11",
                    "{binaryFile}",
                    1, 0),     // 编译分离后，纯运行很快
            "cpp", new LanguageConfig(
                    "main.cpp",
                    "g++ {sourceFile} -o {binaryFile} -O2 -Wall -std=c++17",
                    "{binaryFile}",
                    1, 0),
            "java", new LanguageConfig(
                    "Main.java",
                    "javac -d /tmp {sourceFile}",
                    "java -cp /tmp Main",
                    3, 128),
            "python", new LanguageConfig(
                    "main.py",
                    null,
                    "python3 {sourceFile}", // 绝对路径
                    5, 32)
    );

    public boolean needsCompile() {
        return compile != null;
    }

    public String sourcePath() {
        return "/tmp/" + sourceFile;
    }

    public String binaryPath() {
        // Java: javac 会生成 .class 文件
        if (sourceFile.endsWith(".java")) {
            return "/tmp/" + sourceFile.replace(".java", ".class");
        }
        return "/tmp/" + sourceFile.replaceAll("\\.[^.]+$", "");
    }
}
