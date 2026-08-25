#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
对已在 problems/hdu_vol11.json 中、由 rebuild_statements.py 合并好的 statement
做"渲染安全"的二次修正（不重新 mathify，避免对已包裹的 $...$ 二次处理）：

  1. 换行：Markdown 中单个 \n 会被渲染成空格（软换行），必须把"句子/段落级"的
     换行变成"空行"（双 \n = 新段落）才会真正分行。
     - 题面内部按句断的行 -> 双 \n
     - "输入：" 与 "输出：" 之间只有单 \n -> 双 \n
     做法：先把所有 \n 变成 \n\n，再把 3+ 连续 \n 折叠回 \n\n。
  2. 相邻数学式：两个紧邻的 $...$ 之间没有字符会拼成 $$，被解析成"显示公式"起始，
     必须补一个空格： $n$$(n<100)$ -> $n$ $(n<100)$。
     我们数据里没有真正的块公式（$$ ... $$），所以把所有 $$ 统一补空格即可。

仅修改 statement / inputDescription / outputDescription 三个字符串字段，
不动任何其它字段。先写备份再覆盖。
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "problems" / "hdu_vol11.json"
BAK = ROOT / "problems" / "hdu_vol11.json.bak"


def fix_newlines(s: str) -> str:
    if not s:
        return s
    s = s.replace("\r\n", "\n").replace("\r", "\n")
    # 所有换行先变成双换行（空行），再折叠多余空行为单个空行
    s = s.replace("\n", "\n\n")
    s = re.sub(r"\n{3,}", "\n\n", s)
    s = s.strip()
    return s + "\n"


def fix_dollars(s: str) -> str:
    # 把相邻的 $$ 拆开，中间补空格。循环处理 $$$$ 这类更长连写。
    # 注意：已转义的字面 \$ 不参与（其 $ 前是反斜杠，不会与别的 $ 相邻成 $$）。
    prev = None
    while "$$" in s and s != prev:
        prev = s
        s = s.replace("$$", "$ $")
    return s


def main():
    data = json.loads(SRC.read_text(encoding="utf-8"))
    # 备份
    BAK.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")

    changed = 0
    for p in data:
        for field in ("statement", "inputDescription", "outputDescription"):
            old = p.get(field, "")
            if not isinstance(old, str):
                continue
            new = fix_dollars(fix_newlines(old))
            if new != old:
                p[field] = new
                changed += 1

    SRC.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")

    # ---- 校验 ----
    bad_dd = []      # 仍有 $$ 的（未修净）
    odd = []         # $ 数为奇数（多为字面 \$ 装饰，正常；列出供人工确认）
    for p in data:
        st = p.get("statement", "")
        if "$$" in st:
            bad_dd.append(p["title"])
        if st.count("$") % 2 != 0:
            odd.append(p["title"])

    print(f"题目总数: {len(data)}")
    print(f"被修改的字段数: {changed}")
    print(f"修正后仍有 $$ 的题目: {len(bad_dd)} -> {bad_dd}")
    print(f"statement 中 $ 数为奇数的题目: {len(odd)} -> {odd}")
    print(f"备份已写入: {BAK}")
    print(f"已覆盖写入: {SRC}")


if __name__ == "__main__":
    main()
