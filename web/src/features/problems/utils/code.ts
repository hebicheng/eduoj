import { findByDisplay, findByKey, getLanguageCatalog } from './languageCatalog';

export { getLanguageCatalog, getLanguageKeys } from './languageCatalog';
export type { LanguageOption } from './languageCatalog';

/** 各语言起始模板（占位代码）。入参可传展示名或 key，内部统一按 key 分支。 */
export function defaultCode(language: string) {
  switch (toJudgerKey(language)) {
    case 'python3':
      return '# 读取输入并输出结果\nimport sys\ndata = sys.stdin.read().split()\n# TODO: 在此编写解题代码\n';
    case 'java21':
      return 'import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner sc = new Scanner(System.in);\n        // TODO: 在此编写解题代码\n    }\n}';
    case 'go':
      return 'package main\n\nimport (\n\t"bufio"\n\t"fmt"\n\t"os"\n\t"strings"\n)\n\nfunc main() {\n\tscanner := bufio.NewScanner(os.Stdin)\n\tscanner.Scan()\n\t// TODO: 在此编写解题代码\n}';
    case 'c':
      return '#include <stdio.h>\n#include <stdlib.h>\n#include <string.h>\n\nint main() {\n    // TODO: 在此编写解题代码\n    return 0;\n}';
    default:
      // C++17
      return '#include <iostream>\n#include <vector>\n#include <algorithm>\nusing namespace std;\n\nint main() {\n    ios::sync_with_stdio(false);\n    cin.tie(nullptr);\n    // TODO: 在此编写解题代码\n    return 0;\n}';
  }
}

/**
 * 历史别名 → 当前 key。
 * 覆盖改名前落库/存草稿的旧值（java17）和早期短 key（cpp/java/python），
 * 与后端 LanguageNormalizer 同口径，保证旧草稿仍能正确回显。
 */
const LEGACY_KEY_ALIAS: Record<string, string> = {
  java17: 'java21',
  'Java 17': 'java21',
  cpp: 'cpp17',
  java: 'java21',
  python: 'python3',
};

/** 宽松比较用：去掉空格/下划线/连字符并小写，吃掉 "Python3" / "java 21" 这类写法 */
function loose(s: string) {
  return s.replace(/[\s_-]/g, '').toLowerCase();
}

/** 展示名（或历史 key）→ 判题 key；用于 api.submit、functionTemplates 查找 */
export function toJudgerKey(display: string): string {
  if (!display) return display;
  if (findByKey(display)) return display;
  const exact = findByDisplay(display);
  if (exact) return exact.key;
  const alias = LEGACY_KEY_ALIAS[display];
  if (alias) return alias;
  const target = loose(display);
  const hit = getLanguageCatalog().find((l) => loose(l.key) === target || loose(l.displayName) === target);
  return hit ? hit.key : display;
}

/** 判题 key → 展示名（用于展示） */
export function toDisplayKey(key?: string): string {
  if (!key) return '-';
  return findByKey(toJudgerKey(key))?.displayName ?? key;
}

/** 判题 key → Monaco 编辑器 language ID */
export function judgerKeyToMonaco(key: string): string {
  return findByKey(toJudgerKey(key))?.monaco ?? 'plaintext';
}

/** Monaco 编辑器 language ID：展示名 → monaco id */
export function toMonacoLanguage(display: string, problemType?: string): string {
  if (problemType === 'blank') return 'plaintext';
  return judgerKeyToMonaco(display);
}
