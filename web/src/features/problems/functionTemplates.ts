/**
 * 函数题默认模板常量。
 * 编辑页"填充默认模板"按钮点击后写入当前语言的三个编辑框。
 * 评测时拼接顺序：wrapperPre + 用户代码 + wrapperPost。
 */
export interface FunctionTemplate {
  /** 用户可见骨架：编辑器初始内容（函数签名 + TODO） */
  skeleton: string;
  /** 前置拼接：拼在用户代码最前面（头文件、import、类声明头等） */
  wrapperPre: string;
  /** 后置拼接：拼在用户代码最后面（main 函数、IO 逻辑、类声明尾等） */
  wrapperPost: string;
}

export const DEFAULT_FUNCTION_TEMPLATES: Record<string, FunctionTemplate> = {
  cpp17: {
    skeleton: 'int solution() {\n    // TODO: 请实现此函数\n\n}',
    wrapperPre: '#include <iostream>\n#include <vector>\n#include <algorithm>\nusing namespace std;',
    wrapperPost: 'int main() {\n    ios::sync_with_stdio(false);\n    cin.tie(nullptr);\n\n    // 调用 solution() 并输出结果\n    cout << solution() << endl;\n    return 0;\n}',
  },
  c: {
    skeleton: 'int solution() {\n    // TODO: 请实现此函数\n\n}',
    wrapperPre: '#include <stdio.h>\n#include <stdlib.h>\n#include <string.h>',
    wrapperPost: 'int main() {\n\n    // 调用 solution() 并输出结果\n    printf("%d\\n", solution());\n    return 0;\n}',
  },
  java17: {
    skeleton: 'public int solution() {\n    // TODO: 请实现此函数\n    return 0;\n}',
    wrapperPre: 'import java.util.*;\nimport java.io.*;\n\npublic class Main {',
    wrapperPost: '    public static void main(String[] args) {\n        Scanner sc = new Scanner(System.in);\n        Main obj = new Main();\n        // 调用 solution() 并输出结果\n        System.out.println(obj.solution());\n    }\n}',
  },
  python3: {
    skeleton: 'def solution():\n    # TODO: 请实现此函数\n    pass',
    wrapperPre: 'import sys',
    wrapperPost: 'if __name__ == "__main__":\n    data = sys.stdin.read().split()\n    result = solution()\n    print(result)',
  },
  go: {
    skeleton: 'func solution() int {\n    // TODO: 请实现此函数\n    return 0\n}',
    wrapperPre: 'package main\n\nimport (\n    "bufio"\n    "fmt"\n    "os"\n    "strings"\n)',
    wrapperPost: 'func main() {\n    scanner := bufio.NewScanner(os.Stdin)\n    scanner.Scan()\n    // 调用 solution() 并输出结果\n    fmt.Println(solution())\n}',
  },
};

/** 语言 key → 显示名 */
export const FUNCTION_LANG_LABELS: Record<string, string> = {
  cpp17: 'C++17',
  c: 'C',
  java17: 'Java 17',
  python3: 'Python 3',
  go: 'Go',
};

/** 判题机支持的全部语言 key */
export const ALL_JUDGER_LANGS = ['c', 'cpp17', 'java17', 'python3', 'go'] as const;
