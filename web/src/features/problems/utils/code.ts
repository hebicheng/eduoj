/** 各语言起始模板（占位代码） */
export function defaultCode(language: string) {
  if (language === 'Python 3' || language === 'Python3') {
    return '# 读取输入并输出结果\nimport sys\ndata = sys.stdin.read().split()\n# TODO: 在此编写解题代码\n';
  }
  if (language === 'Java 17') {
    return 'import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner sc = new Scanner(System.in);\n        // TODO: 在此编写解题代码\n    }\n}';
  }
  if (language === 'Go') {
    return 'package main\n\nimport (\n\t"bufio"\n\t"fmt"\n\t"os"\n\t"strings"\n)\n\nfunc main() {\n\tscanner := bufio.NewScanner(os.Stdin)\n\tscanner.Scan()\n\t// TODO: 在此编写解题代码\n}';
  }
  if (language === 'C') {
    return '#include <stdio.h>\n#include <stdlib.h>\n#include <string.h>\n\nint main() {\n    // TODO: 在此编写解题代码\n    return 0;\n}';
  }
  // C++17
  return '#include <iostream>\n#include <vector>\n#include <algorithm>\nusing namespace std;\n\nint main() {\n    ios::sync_with_stdio(false);\n    cin.tie(nullptr);\n    // TODO: 在此编写解题代码\n    return 0;\n}';
}

/** 前端语言名 → 后端 submision key（judger 同 key） */
export const JUDGER_KEY_MAP: Record<string, string> = {
  'C': 'c', 'C++17': 'cpp17', 'Java 17': 'java17', 'Python 3': 'python3', 'Go': 'go',
};
export const DISPLAY_KEY_MAP: Record<string, string> = {
  c: 'C', cpp17: 'C++17', java17: 'Java 17', python3: 'Python 3', go: 'Go',
};

/** display name → judger key（用于 api.submit 和 functionTemplates 查找） */
export function toJudgerKey(display: string): string {
  return JUDGER_KEY_MAP[display] || display;
}

/** judger key → display name（用于展示） */
export function toDisplayKey(key?: string): string {
  if (!key) return '-';
  return DISPLAY_KEY_MAP[key] ?? key;
}

/** Monaco 编辑器 language ID：displayName → monaco id */
export function toMonacoLanguage(display: string, problemType?: string): string {
  if (problemType === 'blank') return 'plaintext';
  if (display.includes('C++')) return 'cpp';
  if (display === 'C') return 'c';
  if (display.includes('Java')) return 'java';
  if (display.includes('Python')) return 'python';
  if (display === 'Go') return 'go';
  return 'plaintext';
}
