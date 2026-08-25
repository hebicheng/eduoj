#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
重建 hdu_vol11.json 的 statement 字段：
1) 解码 HTML 实体（&quot; &#039; 等）
2) 适当换行（按句末标点断句）
3) 把 input / output 描述并入题面，格式：
   （空行）
   输入：xxx
   输出：xxx
4) 公式/符号/数学字母用 markdown / latex 包裹：
   - 指数  n^2 -> $n^{2}$
   - 乘号  ×  -> $a \times b$
   - 不等/范围 (...) 整体包成 latex，并把 <= >= <> =< ≤ ≥ 转义
   - 方括号范围 [a,b] -> $[a,b]$
   - 分数  1/2 -> $1/2$
   - 数学字母（仅当紧贴中文或被逗号列表包裹时）包成 $x$
   不包：英文整词/整句、URL、日期、表情(^-^)、YES/NO/EOF 等词。

只修改 statement；inputDescription/outputDescription/samples/hints 原样保留。
输出 hdu_vol11_updated.json 供人工复核。
"""

import json
import re
import html

SRC = "problems/hdu_vol11.json"
OUT = "problems/hdu_vol11_updated.json"

# 非数学占位（URL / 日期）
NM_PRE = "\u0000"
# latex 临时保护占位
LX_PRE = "\u0001"


# ---------- 1. 全角数学符号归一化（仅数学语境里出现的全角符号） ----------
def normalize_fullwidth(t: str) -> str:
    repl = {
        "（": "(", "）": ")",
        "ｎ": "n", "ｍ": "m",
        "－": "-", "＋": "+", "．": ".", "∶": ":",
        "＝": "=", "＜": "<", "＞": ">",
        # 注意：≤ / ≥ / × 暂不转，留给范围/乘法规则识别
    }
    for k, v in repl.items():
        t = t.replace(k, v)
    return t


# 比较运算符 -> latex（用于范围内部转换）
CMP = r"(?:<=|>=|<>|=<|≤|≥|<|>)"


def convert_cmp(s: str) -> str:
    s = (s.replace("<=", "\\le ").replace(">=", "\\ge ")
          .replace("<>", "\\ne ").replace("=<", "\\le ")
          .replace("≤", "\\le ").replace("≥", "\\ge "))
    return re.sub(r"\s+", " ", s).strip()


# ---------- 2. 保护非数学内容 ----------
def protect_nonmath(t: str):
    slots = {}

    def stash(m):
        key = NM_PRE + str(len(slots)) + NM_PRE
        slots[key] = m.group(0)
        return key

    t = re.sub(r"https?://\S+", stash, t)
    t = re.sub(r"\b\d{4}[/\-.]\d{1,2}[/\-.]\d{1,2}\b", stash, t)
    t = re.sub(r"[A-Za-z]{3,}/\d{2}/\d{2}", stash, t)
    return t, slots


def restore_nonmath(t: str, slots: dict) -> str:
    for k, v in slots.items():
        t = t.replace(k, v)
    return t


# ---------- 3. 括号范围 ----------
def wrap_paren_ranges(t: str) -> str:
    def conv(m):
        inner = m.group(1)
        # 含连续英文单词（如 "... the total number ..."）则不当作数学范围，保留原文
        if re.search(r"[a-z]{3,}", inner):
            return "(" + inner + ")"
        return "$(" + convert_cmp(inner) + ")$"

    # 内部排除 $，避免与已生成的 $...$ 嵌套
    return re.sub(r"\(([^()$]*?" + CMP + r"[^()$]*?)\)", conv, t)


# ---------- 3b. 无括号的范围（如 1≤n≤50） ----------
def wrap_bare_ranges(t: str) -> str:
    # 形如 数字/字母/逗号 (+ 比较符 + 数字/字母/逗号)+ ，被空格或标点分隔；不在 $...$ 内
    pat = r"([0-9A-Za-z,]+(?:\s*" + CMP + r"\s*[0-9A-Za-z,]+)+)"

    def conv(m):
        return "$(" + convert_cmp(m.group(1)) + ")$"

    return re.sub(pat, conv, t)


# ---------- 4. 方括号范围 ----------
def wrap_bracket_ranges(t: str) -> str:
    return re.sub(
        r"\[(-?\d+(?:[，,]\s*-?\d+)*)\]",
        lambda m: "$[" + m.group(1).replace("，", ",") + "]$",
        t,
    )


# ---------- 5. 指数 ----------
def wrap_exponents(t: str) -> str:
    # 不匹配 ^-^ / ^0^ 这类表情（base 非字母数字）
    return re.sub(
        r"([0-9A-Za-z])\^([0-9A-Za-z]+)",
        lambda m: "$%s^{%s}$" % (m.group(1), m.group(2)),
        t,
    )


# ---------- 6. 乘法 × ----------
def wrap_multiplication(t: str) -> str:
    return re.sub(
        r"(\d+|[A-Za-z][A-Za-z0-9_]*)\s*×\s*(\d+|[A-Za-z][A-Za-z0-9_]*)",
        lambda m: "$%s \\times %s$" % (m.group(1), m.group(2)),
        t,
    )


# ---------- 7. 乘法 *（数字间） ----------
def wrap_star_mul(t: str) -> str:
    return re.sub(
        r"(\d+)\s*\*\s*(\d+)",
        lambda m: "$%s \\times %s$" % (m.group(1), m.group(2)),
        t,
    )


# ---------- 8. 分数 ----------
def wrap_fractions(t: str) -> str:
    return re.sub(
        r"(?<=[\s(+\-])\d+\s*/\s*\d+(?=[\s)+\-])",
        lambda m: "$%s$" % m.group(0).replace(" ", ""),
        t,
    )


# ---------- 9. 变量字母（仅数学语境：单字母或字母+数字） ----------
def wrap_variables(t: str) -> str:
    # 先保护已有的 $...$（来自前面的指数/乘/分/范围）
    store = {}

    def stash(m):
        key = LX_PRE + str(len(store)) + LX_PRE
        store[key] = m.group(0)
        return key

    t = re.sub(r"\$[^$]+\$", stash, t)

    cjk = r"\u4e00-\u9fff"
    VAR = r"[A-Za-z]\d*(?![A-Za-z_])"   # 单字母或 字母+数字，且不并入更长标识符
    SEP = r"[，, ]+"                    # 变量列表分隔：至少一个中/英文逗号或空格
    # 9a. 紧贴中文（或左括号/方括号）的逗号变量列表：x1,y1,x2,y2 / a，b / K , M , N
    t = re.sub(
        r"(?<![A-Za-z_])(?<=[" + cjk + r"(\[])(" + VAR + r"(?:" + SEP + VAR + ")+)",
        lambda m: "$" + m.group(1) + "$",
        t,
    )
    # 9b. 单个变量紧贴中文（左或右）；要求变量不被其它英文字母夹住（避免英文单词片段）
    t = re.sub(
        r"([" + cjk + r"])(" + VAR + r")",
        lambda m: m.group(1) + "$" + m.group(2) + "$",
        t,
    )
    t = re.sub(
        r"(?<![A-Za-z_])(" + VAR + r")([" + cjk + r"])",
        lambda m: "$" + m.group(1) + "$" + m.group(2),
        t,
    )

    for k, v in store.items():
        t = t.replace(k, v)
    return t


# ---------- 10. 收尾：占位符 -> 最终 latex ----------
def finalize(t: str) -> str:
    t = t.replace("\\X", "\\times")
    # 兜底：残留全角比较符 / 乘号
    t = t.replace("≤", "\\le").replace("≥", "\\ge").replace("×", "\\times")
    return t


# ---------- 主 mathify ----------
def mathify(t: str) -> str:
    # 原始数据里若出现 $ 都是装饰性噪音（如 @#$%^&*%），先转义为 \$ ；
    # 后续步骤再另行添加真正的 $...$ 数学定界符。
    t = t.replace("$", "\\$")
    t = normalize_fullwidth(t)
    t, nonmath = protect_nonmath(t)
    t = wrap_paren_ranges(t)
    # 先把已生成的范围 span 隐藏，避免裸范围规则再次误入
    lx = {}

    def stash(m):
        key = LX_PRE + str(len(lx)) + LX_PRE
        lx[key] = m.group(0)
        return key

    t = re.sub(r"\$[^$]+\$", stash, t)
    t = wrap_bare_ranges(t)
    t = wrap_bracket_ranges(t)
    # 再次隐藏（含裸范围/方括号产生的新 span），供后续指数/变量规则安全处理
    t = re.sub(r"\$[^$]+\$", stash, t)
    t = wrap_exponents(t)
    t = wrap_multiplication(t)
    t = wrap_star_mul(t)
    t = wrap_fractions(t)
    t = wrap_variables(t)
    for k, v in lx.items():
        t = t.replace(k, v)
    t = restore_nonmath(t, nonmath)
    return t


# ---------- 收尾：保留 unicode 符号，不引入裸 latex（避免坏渲染） ----------
def finalize(t: str) -> str:
    return t


# ---------- 换行 ----------
def add_linebreaks(t: str) -> str:
    parts = re.split(r"(?<=[。！？；;])", t)
    lines = [p.strip() for p in parts if p.strip()]
    return "\n".join(lines)


# ---------- 组装 ----------
def rebuild(problem: dict) -> str:
    stmt = html.unescape(problem.get("statement", "") or "")
    inp = html.unescape(problem.get("inputDescription", "") or "")
    out = html.unescape(problem.get("outputDescription", "") or "")

    stmt = mathify(stmt)
    inp = mathify(inp)
    out = mathify(out)

    stmt = add_linebreaks(stmt)
    inp = add_linebreaks(inp)
    out = add_linebreaks(out)

    return "\n".join([stmt, "", "输入：" + inp, "输出：" + out]).strip() + "\n"


def main():
    data = json.load(open(SRC, encoding="utf-8"))
    out_data = []
    for p in data:
        np = dict(p)
        np["statement"] = rebuild(p)
        out_data.append(np)
    json.dump(out_data, open(OUT, "w", encoding="utf-8"),
               ensure_ascii=False, indent=2)
    print("wrote", OUT, "with", len(out_data), "problems")


if __name__ == "__main__":
    main()
