#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
HDU testdata 结构体检：逐题按题面的输入格式校验 problems/testdata/hdu/<pid>/*.in
检查四类问题：
  1. 全局计数行 C 与实际数据组数不符（如 2048）
  2. 每组自带的计数 n 与该组实际数据量不符
  3. 终止符缺失/多余（0、-1、#、@ 等）
  4. 行内 token 数与题面格式不符
只输出报告，不修改任何文件。
"""
import os, re, sys

TD = "/Users/hebicheng/workspace/OJ-New/problems/testdata/hdu"
sys.path.insert(0, "/Users/hebicheng/workspace/OJ-New")


def lines(t):
    return t.rstrip("\n").split("\n") if t.strip() else []


def toks(t):
    return t.split()


def isint(s):
    return re.fullmatch(r"-?\d+", s) is not None


def isfloat(s):
    try:
        float(s)
        return True
    except ValueError:
        return False


report = {}   # pid -> [(file, msg)]


def err(pid, f, msg):
    report.setdefault(pid, []).append((f, msg))


# ---------- 各题校验器 ----------
def check_2000(t, f, pid):
    for ln in lines(t):
        if len(ln.strip()) != 3:
            err(pid, f, f"行长度应为3: {ln!r}")


def check_2001(t, f, pid):
    for ln in lines(t):
        if len(toks(ln)) != 4:
            err(pid, f, f"每行应4个实数: {ln!r}")


def check_2002(t, f, pid):
    for ln in lines(t):
        if len(toks(ln)) != 1 or not isfloat(ln):
            err(pid, f, f"每行应1个实数: {ln!r}")


def check_2003(t, f, pid):
    check_2002(t, f, pid)


def check_2004(t, f, pid):
    for ln in lines(t):
        if not isint(ln.strip()):
            err(pid, f, f"每行应1个整数: {ln!r}")


def check_2005(t, f, pid):
    for ln in lines(t):
        if not re.fullmatch(r"\d{4}/\d{1,2}/\d{1,2}", ln.strip()):
            err(pid, f, f"日期格式: {ln!r}")


def group_count_lines(t, f, pid, *, item_tokens, term=None, n_range=None, per_line=True):
    """格式：每行(或每块)第一token为n，后跟n个数据；term 为终止值。逐组校验。"""
    ls = lines(t)
    i = 0
    while i < len(ls):
        tk = toks(ls[i])
        if not tk:
            i += 1
            continue
        if not isint(tk[0]):
            err(pid, f, f"第{i+1}行计数不是整数: {ls[i]!r}")
            return
        n = int(tk[0])
        if n == 0 and term == 0:
            if i != len(ls) - 1:
                err(pid, f, f"终止行 0 后还有内容（第{i+1}行）")
            return
        if n_range and not (n_range[0] <= n <= n_range[1]):
            err(pid, f, f"第{i+1}行 n={n} 超出 {n_range}")
        data = tk[1:]
        if per_line:
            if len(data) != n * item_tokens:
                err(pid, f, f"第{i+1}行 声明n={n}，实际数据 {len(data)} 个（应 {n*item_tokens}）: {ls[i][:60]!r}")
            i += 1
        else:
            i += 1
            got = 0
            while got < n and i < len(ls):
                got += 1 if len(toks(ls[i])) == item_tokens else 0
                if len(toks(ls[i])) != item_tokens:
                    err(pid, f, f"第{i+1}行 token数应{item_tokens}: {ls[i][:50]!r}")
                i += 1
            if got != n:
                err(pid, f, f"声明n={n}，实际 {got} 行数据")


def check_2006(t, f, pid):
    group_count_lines(t, f, pid, item_tokens=1)  # n 后跟 n 个整数，同行，多组到 EOF


def check_2007(t, f, pid):
    for i, ln in enumerate(lines(t)):
        if len(toks(ln)) != 2:
            err(pid, f, f"每行应 m n 两个整数: {ln!r}")



def check_2008(t, f, pid):
    tk = toks(t)
    i = 0
    while i < len(tk):
        if not isint(tk[i]):
            err(pid, f, f"第{i+1}个token应为计数n: {tk[i]!r}")
            return
        n = int(tk[i]); i += 1
        if n == 0 and 0 == 0:
            if len(tk) - i != 0:
                err(pid, f, "终止 0 后还有内容")
            return
        if i + n * 1 > len(tk):
            err(pid, f, f"声明n={n}，数据不足（差 {i + n * 1 - len(tk)}）")
            return
        i += n * 1

def check_2009(t, f, pid):
    check_2007(t, f, pid)


def check_2010(t, f, pid):
    check_2007(t, f, pid)


def check_2011(t, f, pid):
    ls = lines(t)
    if len(ls) != 2:
        err(pid, f, f"应为2行: m 一行 + m个整数一行，实际 {len(ls)} 行")
        return
    m = int(ls[0])
    if len(toks(ls[1])) != m:
        err(pid, f, f"第一行 m={m}，第二行实际 {len(toks(ls[1]))} 个")


def check_2012(t, f, pid):
    ls = [l for l in lines(t) if l.strip()]
    if ls and toks(ls[-1]) == ["0", "0"]:
        ls = ls[:-1]
    else:
        err(pid, f, "缺 0 0 终止行")
    for ln in ls:
        if len(toks(ln)) != 2:
            err(pid, f, f"每行应 x y: {ln!r}")


def check_2013(t, f, pid):
    check_2004(t, f, pid)



def check_2014(t, f, pid):
    tk = toks(t)
    i = 0
    while i < len(tk):
        if not isint(tk[i]):
            err(pid, f, f"第{i+1}个token应为计数n: {tk[i]!r}")
            return
        n = int(tk[i]); i += 1
        if n == 0 and None == 0:
            if len(tk) - i != 0:
                err(pid, f, "终止 0 后还有内容")
            return
        if '(3, 100)' and not ((3, 100)[0] <= n <= (3, 100)[1]):
            err(pid, f, f"n={n} 超出 (3, 100)")
        if i + n * 1 > len(tk):
            err(pid, f, f"声明n={n}，数据不足（差 {i + n * 1 - len(tk)}）")
            return
        i += n * 1

def check_2015(t, f, pid):
    check_2007(t, f, pid)



def check_2016(t, f, pid):
    tk = toks(t)
    i = 0
    while i < len(tk):
        if not isint(tk[i]):
            err(pid, f, f"第{i+1}个token应为计数n: {tk[i]!r}")
            return
        n = int(tk[i]); i += 1
        if n == 0 and 0 == 0:
            if len(tk) - i != 0:
                err(pid, f, "终止 0 后还有内容")
            return
        if i + n * 1 > len(tk):
            err(pid, f, f"声明n={n}，数据不足（差 {i + n * 1 - len(tk)}）")
            return
        i += n * 1

def check_2017(t, f, pid):
    ls = lines(t)
    n = int(ls[0])
    if len(ls) - 1 != n:
        err(pid, f, f"第一行 n={n}，实际 {len(ls)-1} 行字符串")


def check_2018(t, f, pid):
    ls = [l for l in lines(t) if l.strip()]
    if ls and ls[-1].strip() == "0":
        ls = ls[:-1]
    else:
        err(pid, f, "缺 0 终止行")
    for ln in ls:
        if not isint(ln.strip()):
            err(pid, f, f"应为整数: {ln!r}")


def check_2019(t, f, pid):
    tk = toks(t)
    i = 0
    while i < len(tk):
        if i + 2 <= len(tk) and tk[i] == '0' and tk[i+1] == '0':
            if len(tk) - i != 2:
                err(pid, f, "终止 0 0 后还有内容")
            return
        if i + 2 > len(tk) or not isint(tk[i]) or not isint(tk[i+1]):
            err(pid, f, f"应 n m: {tk[i:i+2]!r}")
            return
        n = int(tk[i]); i += 2
        if i + n > len(tk):
            err(pid, f, f"声明n={n}，数据不足")
            return
        i += n

def check_2020(t, f, pid):
    tk = toks(t)
    i = 0
    while i < len(tk):
        if not isint(tk[i]):
            err(pid, f, f"第{i+1}个token应为计数n: {tk[i]!r}")
            return
        n = int(tk[i]); i += 1
        if n == 0 and 0 == 0:
            if len(tk) - i != 0:
                err(pid, f, "终止 0 后还有内容")
            return
        if i + n * 1 > len(tk):
            err(pid, f, f"声明n={n}，数据不足（差 {i + n * 1 - len(tk)}）")
            return
        i += n * 1


def check_2021(t, f, pid):
    tk = toks(t)
    i = 0
    while i < len(tk):
        if not isint(tk[i]):
            err(pid, f, f"第{i+1}个token应为计数n: {tk[i]!r}")
            return
        n = int(tk[i]); i += 1
        if n == 0 and 0 == 0:
            if len(tk) - i != 0:
                err(pid, f, "终止 0 后还有内容")
            return
        if i + n * 1 > len(tk):
            err(pid, f, f"声明n={n}，数据不足（差 {i + n * 1 - len(tk)}）")
            return
        i += n * 1

def check_2022(t, f, pid):
    tk = toks(t)
    i = 0
    while i < len(tk):
        m, n = int(tk[i]), int(tk[i + 1])
        i += 2
        need = m * n
        if i + need > len(tk):
            err(pid, f, f"矩阵声明 {m}x{n}，剩余 token 不足")
            return
        i += need


def check_2023(t, f, pid):
    tk = toks(t)
    i = 0
    while i < len(tk):
        n, m = int(tk[i]), int(tk[i + 1])
        i += 2
        if i + n * m > len(tk):
            err(pid, f, f"声明 {n}学生x{m}课程，token 不足")
            return
        i += n * m


def check_2024(t, f, pid):
    ls = lines(t)
    n = int(ls[0])
    if len(ls) - 1 != n:
        err(pid, f, f"第一行 n={n}，实际 {len(ls)-1} 行")


def check_2025(t, f, pid):
    for ln in lines(t):
        if not ln.strip():
            err(pid, f, f"空行: {ln!r}")



def check_2026(t, f, pid):
    for ln in lines(t):
        if not ln.strip():
            err(pid, f, f"空行: {ln!r}")



def check_2027(t, f, pid):
    check_2017(t, f, pid)



def check_2028(t, f, pid):
    tk = toks(t)
    i = 0
    while i < len(tk):
        if not isint(tk[i]):
            err(pid, f, f"第{i+1}个token应为计数n: {tk[i]!r}")
            return
        n = int(tk[i]); i += 1
        if n == 0 and None == 0:
            if len(tk) - i != 0:
                err(pid, f, "终止 0 后还有内容")
            return
        if i + n * 1 > len(tk):
            err(pid, f, f"声明n={n}，数据不足（差 {i + n * 1 - len(tk)}）")
            return
        i += n * 1

def check_2029(t, f, pid):
    check_2017(t, f, pid)


def check_2030(t, f, pid):
    check_2017(t, f, pid)


def check_2031(t, f, pid):
    check_2007(t, f, pid)


def check_2032(t, f, pid):
    for tk_ in toks(t):
        if not isint(tk_):
            err(pid, f, f"应为整数: {tk_!r}")

def check_2033(t, f, pid):
    ls = lines(t)
    n = int(ls[0])
    if len(ls) - 1 != n:
        err(pid, f, f"第一行 N={n}，实际 {len(ls)-1} 行")
        return
    for ln in ls[1:]:
        if len(toks(ln)) != 6:
            err(pid, f, f"每行应6个整数: {ln!r}")


def check_2034(t, f, pid):
    tk = toks(t)
    i = 0
    while i < len(tk):
        n, m = int(tk[i]), int(tk[i + 1]); i += 2
        if n == 0 and m == 0:
            if i != len(tk):
                err(pid, f, "终止 0 0 后还有内容")
            return
        if i + n + m > len(tk):
            err(pid, f, f"声明 n={n} m={m}，token 不足")
            return
        i += n + m


def check_2035(t, f, pid):
    ls = [l for l in lines(t) if l.strip()]
    if toks(ls[-1]) == ["0", "0"]:
        ls = ls[:-1]
    else:
        err(pid, f, "缺 0 0 终止行")
    for ln in ls:
        if len(toks(ln)) != 2:
            err(pid, f, f"每行应 A B: {ln!r}")



def check_2036(t, f, pid):
    tk = toks(t)
    i = 0
    while i < len(tk):
        if not isint(tk[i]):
            err(pid, f, f"第{i+1}个token应为计数n: {tk[i]!r}")
            return
        n = int(tk[i]); i += 1
        if n == 0 and 0 == 0:
            if len(tk) - i != 0:
                err(pid, f, "终止 0 后还有内容")
            return
        if i + n * 2 > len(tk):
            err(pid, f, f"声明n={n}，数据不足（差 {i + n * 2 - len(tk)}）")
            return
        i += n * 2


def check_2037(t, f, pid):
    tk = toks(t)
    i = 0
    terminated = False
    while i < len(tk):
        if not isint(tk[i]):
            err(pid, f, f"第{i+1}个token应为计数n: {tk[i]!r}")
            return
        n = int(tk[i]); i += 1
        if n == 0:
            if len(tk) - i != 0:
                err(pid, f, "终止 0 后还有内容")
            terminated = True
            return
        if i + n * 2 > len(tk):
            err(pid, f, f"声明n={n}，数据不足（差 {i + n * 2 - len(tk)}）")
            return
        for j in range(n):
            a, b = int(tk[i + 2*j]), int(tk[i + 2*j + 1])
            if not (0 <= a <= b <= 100):
                err(pid, f, f"节目区间非法(需0<=s<=e<=100): {a} {b}")
        i += n * 2
    if not terminated:
        err(pid, f, "缺 0 终止行（题面：n=0 表示输入结束）")


def check_2039(t, f, pid):
    ls = lines(t)
    m = int(ls[0])
    if len(ls) - 1 != m:
        err(pid, f, f"第一行 M={m}，实际 {len(ls)-1} 行")
        return
    for ln in ls[1:]:
        if len(toks(ln)) != 3:
            err(pid, f, f"每行应3个数: {ln!r}")


def check_2040(t, f, pid):
    ls = lines(t)
    m = int(ls[0])
    if len(ls) - 1 != m:
        err(pid, f, f"第一行 M={m}，实际 {len(ls)-1} 行")
        return
    for ln in ls[1:]:
        if len(toks(ln)) != 2:
            err(pid, f, f"每行应 A B 两个整数: {ln!r}")


def check_2041(t, f, pid):
    ls = lines(t)
    n = int(ls[0])
    if len(ls) - 1 != n:
        err(pid, f, f"第一行 N={n}，实际 {len(ls)-1} 行")


def check_2042(t, f, pid):
    check_2041(t, f, pid)


def check_2043(t, f, pid):
    check_2041(t, f, pid)


def check_2044(t, f, pid):
    ls = lines(t)
    n = int(ls[0])
    if len(ls) - 1 != n:
        err(pid, f, f"第一行 N={n}，实际 {len(ls)-1} 行")
        return
    for ln in ls[1:]:
        if len(toks(ln)) != 2:
            err(pid, f, f"每行应 a b: {ln!r}")


def check_2045(t, f, pid):
    check_2004(t, f, pid)


def check_2046(t, f, pid):
    check_2004(t, f, pid)


def check_2047(t, f, pid):
    check_2004(t, f, pid)


def check_2048(t, f, pid):
    ls = lines(t)
    c = int(ls[0])
    if len(ls) - 1 != c:
        err(pid, f, f"第一行 C={c}，实际 {len(ls)-1} 行 n")


def check_2049(t, f, pid):
    ls = lines(t)
    n = int(ls[0])
    if len(ls) - 1 != n:
        err(pid, f, f"第一行 C={n}，实际 {len(ls)-1} 行")
        return
    for ln in ls[1:]:
        if len(toks(ln)) != 2:
            err(pid, f, f"每行应 N M: {ln!r}")


def check_2050(t, f, pid):
    check_2041(t, f, pid)


def check_2051(t, f, pid):
    check_2004(t, f, pid)


def check_2052(t, f, pid):
    check_2007(t, f, pid)


def check_2053(t, f, pid):
    check_2004(t, f, pid)


def check_2054(t, f, pid):
    for ln in lines(t):
        if len(toks(ln)) != 2:
            err(pid, f, f"每行应 A B 两个数: {ln!r}")


def check_2055(t, f, pid):
    ls = lines(t)
    n = int(ls[0])
    if len(ls) - 1 != n:
        err(pid, f, f"第一行 T={n}，实际 {len(ls)-1} 行")
        return
    for ln in ls[1:]:
        tk = toks(ln)
        if len(tk) != 2 or not isint(tk[1]):
            err(pid, f, f"每行应 字母 数字: {ln!r}")


def check_2056(t, f, pid):
    for ln in lines(t):
        if len(toks(ln)) != 8:
            err(pid, f, f"每行应8个数: {ln!r}")


def check_2057(t, f, pid):
    for ln in lines(t):
        if len(toks(ln)) != 2:
            err(pid, f, f"每行应两个十六进制数: {ln!r}")


def check_2058(t, f, pid):
    ls = [l for l in lines(t) if l.strip()]
    if toks(ls[-1]) == ["0", "0"]:
        ls = ls[:-1]
    else:
        err(pid, f, "缺 0 0 终止行")
    for ln in ls:
        if len(toks(ln)) != 2:
            err(pid, f, f"每行应 N M: {ln!r}")


def check_2059(t, f, pid):
    tk = toks(t)
    i = 0
    while i < len(tk):
        L = int(tk[i]); N, C, T = int(tk[i+1]), int(tk[i+2]), int(tk[i+3])
        i += 7
        if i + N > len(tk):
            err(pid, f, f"声明 N={N} 个站点，token 不足")
            return
        i += N


def check_2060(t, f, pid):
    ls = lines(t)
    n = int(ls[0])
    if len(ls) - 1 != n:
        err(pid, f, f"第一行 N={n}，实际 {len(ls)-1} 行")
        return
    for ln in ls[1:]:
        if len(toks(ln)) != 3:
            err(pid, f, f"每行应3个整数: {ln!r}")


def check_2061(t, f, pid):
    tk = toks(t)
    i = 0
    cases = int(tk[i]); i += 1
    for c in range(cases):
        if i >= len(tk):
            err(pid, f, f"第{c+1}组数据缺失")
            return
        k = int(tk[i]); i += 1
        # 每行: 课名 学分 得分 -> token 数不定（课名无空格），按 3 tokens 处理
        if i + k * 3 > len(tk):
            err(pid, f, f"第{c+1}组声明 K={k} 门课，token 不足")
            return
        i += k * 3


def check_2062(t, f, pid):
    check_2007(t, f, pid)


def check_2063(t, f, pid):
    tk = toks(t)
    i = 0
    while i < len(tk):
        if not isint(tk[i]):
            err(pid, f, f"应为组头 K M N: {tk[i]!r}")
            return
        k = int(tk[i])
        if k == 0:
            if len(tk) - i != 1:
                err(pid, f, "终止 0 后还有内容")
            return
        if i + 3 + 2 * k > len(tk):
            err(pid, f, f"组头 K M N 与 K={k} 对组合，token 不足")
            return
        i += 3 + 2 * k

def check_2064(t, f, pid):
    check_2004(t, f, pid)


def check_2066(t, f, pid):
    tk = toks(t)
    i = 0
    while i < len(tk):
        T, S, D = int(tk[i]), int(tk[i+1]), int(tk[i+2])
        i += 3
        i += 3 * T
        i += S + D
        if i > len(tk):
            err(pid, f, "token 不足（T/S/D 与实际数据不符）")
            return


def check_2067(t, f, pid):
    ls = [l for l in lines(t) if l.strip()]
    if ls and ls[-1].strip() == "-1":
        ls = ls[:-1]
    else:
        err(pid, f, "缺 -1 终止行")


def check_2068(t, f, pid):
    ls = [l for l in lines(t) if l.strip()]
    if ls and ls[-1].strip() == "0":
        ls = ls[:-1]
    else:
        err(pid, f, "缺 0 终止行")


def check_2069(t, f, pid):
    check_2004(t, f, pid)


def check_2070(t, f, pid):
    ls = [l for l in lines(t) if l.strip()]
    if ls and ls[-1].strip() == "-1":
        ls = ls[:-1]
    else:
        err(pid, f, "缺 -1 终止行")


def check_2071(t, f, pid):
    tk = toks(t)
    i = 0
    cases = int(tk[i]); i += 1
    for c in range(cases):
        n = int(tk[i]); i += 1
        if i + n > len(tk):
            err(pid, f, f"第{c+1}组声明 n={n}，token 不足")
            return
        i += n


def check_2072(t, f, pid):
    ls = lines(t)
    if ls[-1].strip() != "#":
        err(pid, f, "缺 # 终止行")


def check_2073(t, f, pid):
    ls = lines(t)
    n = int(ls[0])
    if len(ls) - 1 != n:
        err(pid, f, f"第一行 N={n}，实际 {len(ls)-1} 行")
        return
    for ln in ls[1:]:
        if len(toks(ln)) != 4:
            err(pid, f, f"每行应4个整数: {ln!r}")


def check_2074(t, f, pid):
    for ln in lines(t):
        tk = toks(ln)
        if len(tk) != 3 or not isint(tk[0]):
            err(pid, f, f"每行应 n 花色1 花色2: {ln!r}")


def check_2075(t, f, pid):
    ls = lines(t)
    n = int(ls[0])
    if len(ls) - 1 != n:
        err(pid, f, f"第一行 T={n}，实际 {len(ls)-1} 行")
        return
    for ln in ls[1:]:
        if len(toks(ln)) != 2:
            err(pid, f, f"每行应 A B: {ln!r}")


def check_2076(t, f, pid):
    ls = lines(t)
    n = int(ls[0])
    if len(ls) - 1 != n:
        err(pid, f, f"第一行 T={n}，实际 {len(ls)-1} 行")
        return
    for ln in ls[1:]:
        if len(toks(ln)) != 3:
            err(pid, f, f"每行应 h m s: {ln!r}")


def check_2077(t, f, pid):
    check_2041(t, f, pid)


def check_2078(t, f, pid):
    ls = [l for l in lines(t) if l.strip()]
    i = 0
    cases = int(ls[i]); i += 1
    for c in range(cases):
        n, m = toks(ls[i]); i += 1
        got = 0
        while got < int(n) and i < len(ls):
            got += 1
            i += 1
        if got != int(n):
            err(pid, f, f"第{c+1}组声明 n={n}，实际 {got} 行")


def check_2079(t, f, pid):
    tk = toks(t)
    i = 0
    cases = int(tk[i]); i += 1
    for c in range(cases):
        n, k = int(tk[i]), int(tk[i+1]); i += 2
        if i + 2 * k > len(tk):
            err(pid, f, f"第{c+1}组声明 k={k}，token 不足")
            return
        i += 2 * k

def check_2080(t, f, pid):
    ls = lines(t)
    n = int(ls[0])
    if len(ls) - 1 != n:
        err(pid, f, f"第一行 T={n}，实际 {len(ls)-1} 行")
        return
    for ln in ls[1:]:
        if len(toks(ln)) != 4:
            err(pid, f, f"每行应4个实数: {ln!r}")


def check_2081(t, f, pid):
    ls = lines(t)
    n = int(ls[0])
    if len(ls) - 1 != n:
        err(pid, f, f"第一行 N={n}，实际 {len(ls)-1} 行")
        return
    for ln in ls[1:]:
        if len(ln.strip()) != 11:
            err(pid, f, f"手机号应11位: {ln!r}")


def check_2082(t, f, pid):
    ls = lines(t)
    n = int(ls[0])
    if len(ls) - 1 != n:
        err(pid, f, f"第一行 N={n}，实际 {len(ls)-1} 行")
        return
    for ln in ls[1:]:
        if len(toks(ln)) != 26:
            err(pid, f, f"每行应26个整数: {ln[:50]!r}")


def check_2083(t, f, pid):
    tk = toks(t)
    i = 0
    cases = int(tk[i]); i += 1
    for c in range(cases):
        n = int(tk[i]); i += 1
        if i + n > len(tk):
            err(pid, f, f"第{c+1}组声明 N={n}，token 不足")
            return
        i += n

def check_2084(t, f, pid):
    ls = [l for l in lines(t) if l.strip()]
    i = 0
    cases = int(ls[i]); i += 1
    for c in range(cases):
        n = int(ls[i]); i += 1
        got = 0
        while got < n and i < len(ls):
            if len(toks(ls[i])) != got + 1:
                err(pid, f, f"数塔第{got+1}行应有{got+1}个数: {ls[i][:40]!r}")
            got += 1
            i += 1
        if got != n:
            err(pid, f, f"第{c+1}组声明 N={n}，实际 {got} 行")


def check_2085(t, f, pid):
    ls = [l for l in lines(t) if l.strip()]
    if ls and ls[-1].strip() == "-1":
        ls = ls[:-1]
    else:
        err(pid, f, "缺 -1 终止行")


def check_2086(t, f, pid):
    tk = toks(t)
    i = 0
    while i < len(tk):
        n = int(tk[i])
        i += 1
        if i + 2 + n > len(tk):
            err(pid, f, f"声明 n={n}，token 不足")
            return
        i += 2 + n


def check_2087(t, f, pid):
    ls = lines(t)
    if ls[-1].strip() != "#":
        err(pid, f, "缺 # 终止行")
    for ln in [l for l in ls[:-1] if l.strip()]:
        if len(toks(ln)) != 2:
            err(pid, f, f"每行应 布条 小饰条 两个token: {ln[:50]!r}")

def check_2088(t, f, pid):
    tk = toks(t)
    i = 0
    while i < len(tk):
        if not isint(tk[i]):
            err(pid, f, f"第{i+1}个token应为计数n: {tk[i]!r}")
            return
        n = int(tk[i]); i += 1
        if n == 0 and 0 == 0:
            if len(tk) - i != 0:
                err(pid, f, "终止 0 后还有内容")
            return
        if i + n * 1 > len(tk):
            err(pid, f, f"声明n={n}，数据不足（差 {i + n * 1 - len(tk)}）")
            return
        i += n * 1

def check_2089(t, f, pid):
    ls = [l for l in lines(t) if l.strip()]
    if toks(ls[-1]) == ["0", "0"]:
        ls = ls[:-1]
    else:
        err(pid, f, "缺 0 0 终止行")
    for ln in ls:
        if len(toks(ln)) != 2:
            err(pid, f, f"每行应 n m: {ln!r}")


def check_2090(t, f, pid):
    for ln in lines(t):
        if len(toks(ln)) != 3:
            err(pid, f, f"每行应 菜种 数量 单价: {ln!r}")


def check_2091(t, f, pid):
    ls = lines(t)
    if ls[-1].strip() != "@":
        err(pid, f, "缺 @ 终止行")
    for ln in ls[:-1]:
        tk = toks(ln)
        if len(tk) != 2 or not isint(tk[1]):
            err(pid, f, f"每行应 字符 高度: {ln!r}")


def check_2092(t, f, pid):
    ls = [l for l in lines(t) if l.strip()]
    if toks(ls[-1]) == ["0", "0"]:
        ls = ls[:-1]
    else:
        err(pid, f, "缺 0 0 终止行")
    for ln in ls:
        if len(toks(ln)) != 2:
            err(pid, f, f"每行应 n m: {ln!r}")


def check_2093(t, f, pid):
    tk = toks(t)
    n, m = int(tk[0]), int(tk[1])
    rest = len(tk) - 2
    if rest % (1 + n) != 0:
        err(pid, f, f"学生数据 {rest} 个 token，不能按每人 {1+n} 整除")
    else:
        if rest // (1 + n) > 255:
            err(pid, f, f"学生数 {rest // (1+n)} 超过标程 S[256] 上限")

def check_2094(t, f, pid):
    tk = toks(t)
    i = 0
    while i < len(tk):
        n = int(tk[i]); i += 1
        if n == 0:
            if i != len(tk):
                err(pid, f, "终止 0 后还有内容")
            return
        if i + 2 * n > len(tk):
            err(pid, f, f"声明 n={n} 对结果，token 不足")
            return
        i += 2 * n


def check_2095(t, f, pid):
    tk = toks(t)
    i = 0
    while i < len(tk):
        n = int(tk[i])
        if n == 0:
            if len(tk) - i != 1:
                err(pid, f, "终止 0 后还有内容")
            return
        i += 1
        if i + n > len(tk):
            err(pid, f, f"声明 n={n}，token 不足")
            return
        i += n


def check_2096(t, f, pid):
    ls = lines(t)
    n = int(ls[0])
    if len(ls) - 1 != n:
        err(pid, f, f"第一行 T={n}，实际 {len(ls)-1} 行")
        return
    for ln in ls[1:]:
        if len(toks(ln)) != 2:
            err(pid, f, f"每行应 A B: {ln!r}")


def check_2097(t, f, pid):
    ls = [l for l in lines(t) if l.strip()]
    if ls and ls[-1].strip() == "0":
        ls = ls[:-1]
    else:
        err(pid, f, "缺 0 终止行")


def check_2098(t, f, pid):
    ls = [l for l in lines(t) if l.strip()]
    if ls and ls[-1].strip() == "0":
        ls = ls[:-1]
    else:
        err(pid, f, "缺 0 终止行")
    for ln in ls:
        if not isint(ln.strip()):
            err(pid, f, f"应为偶数: {ln!r}")


def check_2099(t, f, pid):
    ls = [l for l in lines(t) if l.strip()]
    if toks(ls[-1]) == ["0", "0"]:
        ls = ls[:-1]
    else:
        err(pid, f, "缺 0 0 终止行")
    for ln in ls:
        if len(toks(ln)) != 2:
            err(pid, f, f"每行应 a b: {ln!r}")


CHECKERS = {}
for _name, _fn in list(globals().items()):
    if _name.startswith("check_") and callable(_fn):
        CHECKERS[_name[6:]] = _fn




# ══════════ 值域/语义体检（题面声明的约束，第二遍） ══════════
VALUE_SPECS = {}


def _stream(t, head=1, item_tokens=1, term=None, term_len=None, items_int=True):
    """按 token 流产出 (n, items)。
    head: 每组头部长度（最后一个 head token 是计数 n）；
    term/term_len: 终止组头的字符串匹配；
    items_int: 是否把数据 token 转成 int（纯字符串数据如 2094 传 False）。"""
    tk = toks(t)
    i = 0
    tl = term_len if term_len is not None else 1
    while i < len(tk):
        if term is not None and tk[i:i + tl] == [term] * tl:
            if len(tk) - i != tl:
                raise ValueError("终止符后还有内容")
            return
        if i + head > len(tk):
            raise ValueError(f"组头不足: {tk[i:]}")
        n = int(tk[i + head - 1])
        if n <= 0:
            raise ValueError(f"组计数非正: {n}")
        items = tk[i + head:i + head + n * item_tokens]
        if len(items) < n * item_tokens:
            raise ValueError(f"组数据不足: n={n}, 差 {n*item_tokens - len(items)}")
        i += head + n * item_tokens
        if items_int:
            items = [int(x) for x in items]
        yield n, items


def _ints(t):
    return [int(x) for x in toks(t) if isint(x)]


def _bad(vals, lo=None, hi=None):
    return [v for v in vals if (lo is not None and v < lo) or (hi is not None and v > hi)]


def _reg(pid):
    def deco(fn):
        VALUE_SPECS[pid] = fn
        return fn
    return deco


@_reg("2006")
def _(t, f, pid):
    for ln in lines(t):
        tk = toks(ln)
        n = int(tk[0])
        items = [int(x) for x in tk[1:]]
        if len(items) != n:
            err(pid, f, f"声明n={n}，实际 {len(items)} 个: {ln[:40]!r}")
        elif not any(v % 2 != 0 for v in items):
            err(pid, f, f"组内无奇数（题面保证至少一个）: {ln[:40]!r}")


@_reg("2008")
def _(t, f, pid):
    for n, items in _stream(t, term="0", items_int=False):
        if not (1 <= n <= 99):
            err(pid, f, f"n={n} 超出 [1,99]")


@_reg("2009")
def _(t, f, pid):
    tk = toks(t)
    for i in range(0, len(tk) - 1, 2):
        n, m = int(tk[i]), int(tk[i + 1])
        if not (1 <= n <= 9999 and 1 <= m <= 999):
            err(pid, f, f"n={n} m={m} 超出题面范围")


@_reg("2010")
def _(t, f, pid):
    tk = toks(t)
    for i in range(0, len(tk) - 1, 2):
        m, n = int(tk[i]), int(tk[i + 1])
        if not (100 <= m <= n <= 999):
            err(pid, f, f"违反 100<=m<=n<=999: {m},{n}")


@_reg("2011")
def _(t, f, pid):
    ls = lines(t)
    m = int(ls[0])
    if not (1 <= m <= 99):
        err(pid, f, f"m={m} 超出 [1,99]")
    vals = _bad([int(x) for x in toks(ls[1])], 1, 999)
    if len(toks(ls[1])) != m:
        err(pid, f, f"第二行应 {m} 个数")
    if vals:
        err(pid, f, f"n 超出 [1,999]: {vals[:3]}")


@_reg("2013")
def _(t, f, pid):
    bad = _bad(_ints(t), 2, 29)
    if bad:
        err(pid, f, f"n 超出 [2,29]: {bad[:3]}")


@_reg("2015")
def _(t, f, pid):
    tk = toks(t)
    for i in range(0, len(tk) - 1, 2):
        if not (1 <= int(tk[i]) <= 100 and 1 <= int(tk[i + 1])):
            err(pid, f, f"n m 超出范围: {tk[i]},{tk[i+1]}")


@_reg("2017")
def _(t, f, pid):
    ls = lines(t)
    for ln in ls[1:]:
        if not re.fullmatch(r"[A-Za-z0-9]*", ln):
            err(pid, f, f"含非字母数字字符: {ln[:40]!r}")


@_reg("2018")
def _(t, f, pid):
    vals = [int(x) for x in toks(t) if x != "0"]
    bad = _bad(vals, 1, 54)
    if bad:
        err(pid, f, f"n 超出 [1,54]: {bad[:3]}")


@_reg("2023")
def _(t, f, pid):
    tk = toks(t)
    i = 0
    while i + 1 < len(tk) + 1 and i < len(tk):
        n, m = int(tk[i]), int(tk[i + 1]); i += 2
        if not (1 <= n <= 50 and 1 <= m <= 5):
            err(pid, f, f"n={n} m={m} 超出 1<=n<=50,1<=m<=5")
            return
        i += n * m


@_reg("2024")
def _(t, f, pid):
    for ln in lines(t)[1:]:
        if len(ln) > 50:
            err(pid, f, f"字符串超50: {ln[:30]!r}")


@_reg("2025")
def _(t, f, pid):
    for ln in lines(t):
        if len(ln) > 100 or not re.fullmatch(r"[A-Za-z]*", ln):
            err(pid, f, f"超100或含非字母: {ln[:30]!r}")


@_reg("2026")
def _(t, f, pid):
    for ln in lines(t):
        if len(ln) > 100:
            err(pid, f, f"句子超100: {ln[:30]!r}")


@_reg("2027")
def _(t, f, pid):
    for ln in lines(t)[1:]:
        if len(ln) > 100:
            err(pid, f, f"字符串超100: {ln[:30]!r}")


@_reg("2031")
def _(t, f, pid):
    tk = toks(t)
    for i in range(0, len(tk) - 1, 2):
        if not (2 <= int(tk[i + 1]) <= 10):
            err(pid, f, f"R 超出 [2,10]: {tk[i+1]}")


@_reg("2032")
def _(t, f, pid):
    bad = _bad(_ints(t), 1, 30)
    if bad:
        err(pid, f, f"n 超出 [1,30]: {bad[:3]}")


@_reg("2033")
def _(t, f, pid):
    for ln in lines(t)[1:]:
        tk = toks(ln)
        if len(tk) != 6:
            continue
        ah, am, as_, bh, bm, bs = map(int, tk)
        for m_, s_ in ((am, as_), (bm, bs)):
            if not (0 <= m_ < 60 and 0 <= s_ < 60):
                err(pid, f, f"分/秒超 [0,59]: {m_},{s_}")




@_reg("2035")
def _(t, f, pid):
    tk = toks(t)
    if tk[-2:] == ["0", "0"]:
        tk = tk[:-2]
    bad = _bad([int(x) for x in tk], 1, 10000)
    if bad:
        err(pid, f, f"A/B 超出 [1,10000]: {bad[:3]}")


@_reg("2036")
def _(t, f, pid):
    for n, items in _stream(t, item_tokens=2, term="0"):
        if not (3 <= n <= 100):
            err(pid, f, f"n={n} 超出 [3,100]")


@_reg("2039")
def _(t, f, pid):
    ls = lines(t)
    for ln in ls[1:]:
        a, b, c = (float(x) for x in toks(ln))
        for v in (a, b, c):
            if not (0 < v < 1000):
                err(pid, f, f"边长超 (0,1000): {v}")


@_reg("2040")
def _(t, f, pid):
    ls = lines(t)
    bad = []
    for ln in ls[1:]:
        bad += [int(x) for x in toks(ln) if not (0 <= int(x) <= 600000)]
    if bad:
        err(pid, f, f"A/B 超出 [0,600000]: {bad[:3]}")


@_reg("2041")
def _(t, f, pid):
    for n, items in _stream(t):
        if not (1 <= n <= 40):
            err(pid, f, f"N={n} 超出 [1,40]")
        bad = _bad(items, 1, 40)
        if bad:
            err(pid, f, f"M 超出 [1,40]: {bad[:3]}")


@_reg("2042")
def _(t, f, pid):
    for n, items in _stream(t):
        if not (1 <= n <= 100):
            err(pid, f, f"N={n} 超出 [1,100]")
        bad = _bad(items, 1, 30)
        if bad:
            err(pid, f, f"a 超出 (0,30]: {bad[:3]}")


@_reg("2043")
def _(t, f, pid):
    for ln in lines(t)[1:]:
        if len(ln) > 50:
            err(pid, f, f"密码超50: {ln[:20]!r}")
        if not re.fullmatch(r"[A-Za-z0-9~!@#$%^]*", ln):
            err(pid, f, f"含四类字符之外的字符: {ln[:20]!r}")


@_reg("2044")
def _(t, f, pid):
    ls = lines(t)
    for ln in ls[1:]:
        a, b = toks(ln)
        if not (0 < int(a) < int(b) < 50):
            err(pid, f, f"违反 0<a<b<50: {ln!r}")


@_reg("2045")
def _(t, f, pid):
    bad = _bad(_ints(t), 1, 50)
    if bad:
        err(pid, f, f"n 超出 [1,50]: {bad[:3]}")


@_reg("2046")
def _(t, f, pid):
    bad = _bad(_ints(t), 1, 50)
    if bad:
        err(pid, f, f"n 超出 [1,50]: {bad[:3]}")


@_reg("2047")
def _(t, f, pid):
    bad = _bad(_ints(t), 1, 39)
    if bad:
        err(pid, f, f"n 超出 [1,39]: {bad[:3]}")


@_reg("2048")
def _(t, f, pid):
    for n, items in _stream(t):
        bad = _bad(items, 2, 20)
        if bad:
            err(pid, f, f"n 超出 (1,20]: {bad[:3]}")


@_reg("2049")
def _(t, f, pid):
    ls = lines(t)
    for ln in ls[1:]:
        n_, m_ = toks(ln)
        if not (1 < int(m_) <= int(n_) <= 20):
            err(pid, f, f"违反 1<M<=N<=20: {ln!r}")


@_reg("2050")
def _(t, f, pid):
    for n, items in _stream(t):
        bad = _bad(items, 1, 10000)
        if bad:
            err(pid, f, f"n 超出 (0,10000]: {bad[:3]}")


@_reg("2051")
def _(t, f, pid):
    bad = _bad(_ints(t), 1, 999)
    if bad:
        err(pid, f, f"n 超出 (0,1000): {bad[:3]}")


@_reg("2052")
def _(t, f, pid):
    for ln in lines(t):
        n, m = toks(ln)
        if not (0 < int(n) < 75 and 0 < int(m) < 75 and int(n) % 2 == 1):
            err(pid, f, f"违反 0<n<75 奇数, 0<m<75: {ln!r}")


@_reg("2053")
def _(t, f, pid):
    bad = _bad(_ints(t), 1, 100000)
    if bad:
        err(pid, f, f"n 超出 (0,1e5]: {bad[:3]}")


@_reg("2055")
def _(t, f, pid):
    for ln in lines(t)[1:]:
        tk = toks(ln)
        if len(tk) == 2 and not (-52 <= int(tk[1]) <= 52):
            err(pid, f, f"数值超界: {ln!r}")


@_reg("2056")
def _(t, f, pid):
    for ln in lines(t):
        vals = [float(x) for x in toks(ln)]
        bad = [v for v in vals if v <= 0]
        if bad:
            err(pid, f, f"坐标应为正数: {bad[:3]}")


@_reg("2058")
def _(t, f, pid):
    tk = toks(t)
    if tk[-2:] == ["0", "0"]:
        tk = tk[:-2]
    bad = [x for x in tk if not (1 <= int(x) <= 1000000000)]
    if bad:
        err(pid, f, f"N/M 超出 [1,1e9]: {bad[:3]}")


@_reg("2059")
def _(t, f, pid):
    tk = toks(t)
    i = 0
    while i < len(tk):
        L = int(tk[i]); N, C, T = int(tk[i+1]), int(tk[i+2]), int(tk[i+3])
        VR, VT1, VT2 = int(tk[i+4]), int(tk[i+5]), int(tk[i+6])
        i += 7
        st = [int(x) for x in tk[i:i + N]]; i += N
        if not (L >= 1 and 0 <= N <= 100 and C >= 0 and T >= 0 and VR >= 1 and VT1 >= 1 and VT2 >= 1):
            err(pid, f, f"L/N/C/T/速度超界: {L},{N},{C},{T},{VR},{VT1},{VT2}")
        if any(not (0 < st[k] < st[k + 1] < L) for k in range(N - 1)) or (N >= 1 and not (0 < st[0] < L)):
            err(pid, f, f"站点不满足 0<p1<...<pn<L: {st[:5]}")


@_reg("2061")
def _(t, f, pid):
    tk = toks(t)
    i = 1
    cases = int(tk[0])
    for c in range(cases):
        k = int(tk[i]); i += 1
        for _ in range(k):
            credit, score = int(tk[i + 1]), int(tk[i + 2])
            if not (1 <= credit <= 10 and 0 <= score <= 100):
                err(pid, f, f"学分/成绩超界: {tk[i+1]},{tk[i+2]}")
            i += 3


@_reg("2062")
def _(t, f, pid):
    tk = toks(t)
    for i in range(0, len(tk) - 1, 2):
        n, m = int(tk[i]), int(tk[i + 1])
        if not (1 <= n <= 20 and 1 <= m):
            err(pid, f, f"违反 0<n<=20, 0<m: {n},{m}")


@_reg("2063")
def _(t, f, pid):
    tk = toks(t)
    i = 0
    while i < len(tk):
        k = int(tk[i])
        if k == 0:
            return
        M, N = int(tk[i + 1]), int(tk[i + 2])
        if not (0 < k <= 1000 and 1 <= M <= 500 and 1 <= N <= 500):
            err(pid, f, f"K/M/N 超界: {k},{M},{N}")
        i += 3
        for _ in range(k):
            a, b = int(tk[i]), int(tk[i + 1])
            if not (1 <= a <= M and 1 <= b <= N):
                err(pid, f, f"组合对超界: {a},{b}")
            i += 2


@_reg("2064")
def _(t, f, pid):
    bad = _bad(_ints(t), 1, 35)
    if bad:
        err(pid, f, f"N 超出 [1,35]: {bad[:3]}")


@_reg("2066")
def _(t, f, pid):
    tk = toks(t)
    i = 0
    while i < len(tk):
        T, S, D = int(tk[i]), int(tk[i+1]), int(tk[i+2]); i += 3
        for _ in range(T):
            a, b = int(tk[i]), int(tk[i+1])
            if not (1 <= a <= 1000 and 1 <= b <= 1000):
                err(pid, f, f"边端点超 [1,1000]: {a},{b}")
            i += 3
        for v in [int(x) for x in tk[i:i + S + D]]:
            if not (1 <= v <= 1000):
                err(pid, f, f"城市编号超 [1,1000]: {v}")
        i += S + D


@_reg("2067")
def _(t, f, pid):
    vals = [int(x) for x in toks(t) if x != "-1"]
    bad = _bad(vals, 1, 35)
    if bad:
        err(pid, f, f"n 超出 [1,35]: {bad[:3]}")


@_reg("2068")
def _(t, f, pid):
    vals = [int(x) for x in toks(t) if x != "0"]
    bad = _bad(vals, 1, 25)
    if bad:
        err(pid, f, f"n 超出 [1,25]: {bad[:3]}")


@_reg("2069")
def _(t, f, pid):
    bad = _bad(_ints(t), 0, 250)
    if bad:
        err(pid, f, f"金额超出 [0,250]: {bad[:3]}")


@_reg("2070")
def _(t, f, pid):
    vals = [int(x) for x in toks(t) if x != "-1"]
    bad = _bad(vals, 0, 50)
    if bad:
        err(pid, f, f"n 超出 [0,50]: {bad[:3]}")


@_reg("2071")
def _(t, f, pid):
    tk = toks(t)
    i = 0
    cases = int(tk[i]); i += 1
    for c in range(cases):
        n = int(tk[i]); i += 1
        if not (1 <= n <= 100):
            err(pid, f, f"n={n} 超出 [1,100]")
        i += n


@_reg("2072")
def _(t, f, pid):
    for ln in lines(t)[:-1]:
        if not re.fullmatch(r"[a-z ]*", ln):
            err(pid, f, f"含小写字母/空格之外的字符: {ln[:40]!r}")


@_reg("2073")
def _(t, f, pid):
    tk = toks(t)
    n = int(tk[0])
    if not (1 <= n <= 100):
        err(pid, f, f"N={n} 超出 [1,100]")
    bad = _bad([int(x) for x in tk[1:]], 0, 100)
    if bad:
        err(pid, f, f"坐标超出 [0,100]: {bad[:3]}")


@_reg("2074")
def _(t, f, pid):
    for ln in lines(t):
        tk = toks(ln)
        if len(tk) == 3 and isint(tk[0]) and not (0 < int(tk[0]) < 80 and int(tk[0]) % 2 == 1):
            err(pid, f, f"n 应为 0<n<80 的奇数: {ln!r}")


@_reg("2075")
def _(t, f, pid):
    tk = toks(t)
    bad = [x for x in tk[1:] if not (1 <= int(x) < 1000000000)]
    if bad:
        err(pid, f, f"A/B 超出 [1,1e9): {bad[:3]}")


@_reg("2076")
def _(t, f, pid):
    for ln in lines(t)[1:]:
        h, m_, s_ = (int(x) for x in toks(ln))
        if not (0 <= h < 24 and 0 <= m_ < 60 and 0 <= s_ < 60):
            err(pid, f, f"h/m/s 超界: {h},{m_},{s_}")


@_reg("2077")
def _(t, f, pid):
    for n, items in _stream(t):
        if not (1 <= n <= 20):
            err(pid, f, f"T={n} 超出 [1,20]")
        bad = _bad(items, 1, 20)
        if bad:
            err(pid, f, f"n 超出 [1,20]: {bad[:3]}")


@_reg("2078")
def _(t, f, pid):
    ls = lines(t)
    i = 1
    cases = int(ls[0])
    for c in range(cases):
        n, m = (int(x) for x in toks(ls[i])); i += 1
        if not (1 <= n <= 40 and 1 <= m <= n):
            err(pid, f, f"n/m 超界: {n},{m}")
        vals = [int(toks(ls[i + j])[0]) for j in range(n)]
        bad = _bad(vals, 1, 100)
        if bad:
            err(pid, f, f"难度值超出 [1,100]: {bad[:3]}")
        i += n


@_reg("2079")
def _(t, f, pid):
    tk = toks(t)
    i = 0
    cases = int(tk[i]); i += 1
    for c in range(cases):
        n, k = int(tk[i]), int(tk[i + 1]); i += 2
        if not (1 <= n <= 40 and 1 <= k <= 8):
            err(pid, f, f"n/k 超界: {n},{k}")
        for _ in range(k):
            a, b = int(tk[i]), int(tk[i + 1])
            if not (1 <= a <= 8 and 1 <= b <= 10):
                err(pid, f, f"学分/门数超界: {a},{b}")
            i += 2


@_reg("2080")
def _(t, f, pid):
    for ln in lines(t)[1:]:
        vals = [float(x) for x in toks(ln)]
        bad = [v for v in vals if not (-10000 <= v <= 10000)]
        if bad:
            err(pid, f, f"坐标超 [-10000,10000]: {bad[:3]}")
        if vals and vals[0] == vals[1] == 0:
            err(pid, f, "零向量（夹角无定义）")


@_reg("2081")
def _(t, f, pid):
    for ln in lines(t)[1:]:
        if not re.fullmatch(r"\d{11}", ln.strip()):
            err(pid, f, f"非11位数字手机号: {ln!r}")


@_reg("2082")
def _(t, f, pid):
    ls = lines(t)
    bad = []
    for ln in ls[1:]:
        bad += [int(x) for x in toks(ln) if not (0 <= int(x) <= 20)]
    if bad:
        err(pid, f, f"计数超出 [0,20]: {bad[:3]}")


@_reg("2083")
def _(t, f, pid):
    tk = toks(t)
    i = 0
    cases = int(tk[i]); i += 1
    for c in range(cases):
        n = int(tk[i]); i += 1
        if not (1 <= n <= 500):
            err(pid, f, f"N={n} 超出 [1,500]")
        bad = _bad([int(x) for x in tk[i:i + n]], 1, 10000)
        if bad:
            err(pid, f, f"坐标超出 [1,10000]: {bad[:3]}")
        i += n


@_reg("2084")
def _(t, f, pid):
    tk = toks(t)
    i = 0
    cases = int(tk[i]); i += 1
    for c in range(cases):
        n = int(tk[i]); i += 1
        if not (1 <= n <= 100):
            err(pid, f, f"N={n} 超出 [1,100]")
        bad = _bad([int(x) for x in tk[i:i + n * (n + 1) // 2]], 0, 99)
        if bad:
            err(pid, f, f"数塔值超出 [0,99]: {bad[:3]}")
        i += n * (n + 1) // 2


@_reg("2085")
def _(t, f, pid):
    vals = [int(x) for x in toks(t) if x != "-1"]
    bad = _bad(vals, 0, 33)
    if bad:
        err(pid, f, f"n 超出 [0,33]: {bad[:3]}")


@_reg("2086")
def _(t, f, pid):
    tk = toks(t)
    i = 0
    while i < len(tk):
        n = int(tk[i])
        if not (1 <= n <= 3000):
            err(pid, f, f"n={n} 超出 [1,3000]")
        i += 1
        float(tk[i]); float(tk[i + 1])
        i += 2 + n
        for x in tk[i - 2:i]:
            float(x)


@_reg("2087")
def _(t, f, pid):
    for ln in lines(t)[:-1]:
        tk = toks(ln)
        if len(tk) == 2:
            for x in tk:
                if len(x) > 1000:
                    err(pid, f, f"布条/小饰条超1000字符")


@_reg("2088")
def _(t, f, pid):
    for n, items in _stream(t, term="0"):
        if not (1 <= n <= 50):
            err(pid, f, f"n={n} 超出 [1,50]")
        bad = _bad(items, 1, 100)
        if bad:
            err(pid, f, f"高度超出 [1,100]: {bad[:3]}")
        if items and sum(items) % n != 0:
            err(pid, f, f"总数 {sum(items)} 不能被 n={n} 整除（题面前提）")


@_reg("2089")
def _(t, f, pid):
    tk = toks(t)
    if tk[-2:] == ["0", "0"]:
        tk = tk[:-2]
    for i in range(0, len(tk) - 1, 2):
        n, m = int(tk[i]), int(tk[i + 1])
        if not (0 < n <= m < 1000000):
            err(pid, f, f"违反 0<n<=m<1e6: {n},{m}")


@_reg("2091")
def _(t, f, pid):
    for ln in lines(t)[:-1]:
        tk = toks(ln)
        if len(tk) == 2 and not (0 < int(tk[1]) < 41):
            err(pid, f, f"高度超 (0,40): {ln!r}")


@_reg("2092")
def _(t, f, pid):
    tk = toks(t)
    if tk[-2:] == ["0", "0"]:
        tk = tk[:-2]
    bad = [x for x in tk if not (-10000 < int(x) < 10000)]
    if bad:
        err(pid, f, f"超出 (-10000,10000): {bad[:3]}")


@_reg("2093")
def _(t, f, pid):
    tk = toks(t)
    n, m = int(tk[0]), int(tk[1])
    if not (1 <= n <= 12 and 10 <= m <= 20):
        err(pid, f, f"n/m 超界: {n},{m}")


@_reg("2094")
def _(t, f, pid):
    for n, items in _stream(t, item_tokens=2, term="0", items_int=False):
        if not (1 <= n < 1000):
            err(pid, f, f"n={n} 超出 [1,1000)")


@_reg("2095")
def _(t, f, pid):
    for n, items in _stream(t, term="0"):
        if not (1 <= n < 1000000 and n % 2 == 1):
            err(pid, f, f"n={n} 应为奇数且 <1e6")
        bad = _bad(items, 1, 2**31 - 1)
        if bad:
            err(pid, f, f"卡号超界: {bad[:3]}")


@_reg("2096")
def _(t, f, pid):
    tk = toks(t)
    bad = [x for x in tk[1:] if not (0 <= int(x) <= 2147483647)]
    if bad:
        err(pid, f, f"A/B 超 int 非负范围: {bad[:3]}")


@_reg("2097")
def _(t, f, pid):
    vals = [int(x) for x in toks(t) if x != "0"]
    bad = _bad(vals, 1000, 9999)
    if bad:
        err(pid, f, f"非四位正整数: {bad[:3]}")


@_reg("2098")
def _(t, f, pid):
    vals = [int(x) for x in toks(t) if x != "0"]
    bad = [v for v in vals if not (2 <= v <= 10000 and v % 2 == 0)]
    if bad:
        err(pid, f, f"非正偶数或超10000: {bad[:3]}")


@_reg("2099")
def _(t, f, pid):
    tk = toks(t)
    if tk[-2:] == ["0", "0"]:
        tk = tk[:-2]
    for i in range(0, len(tk) - 1, 2):
        a, b = int(tk[i]), int(tk[i + 1])
        if not (0 < a < 10000 and 10 < b < 100):
            err(pid, f, f"违反 0<a<10000, 10<b<100: {a},{b}")


def main():
    pids = sorted((p for p in os.listdir(TD) if not p.startswith("_") and os.path.isdir(os.path.join(TD, p))), key=int)
    total_files = 0
    for pid in pids:
        checker = CHECKERS.get(pid)
        if not checker:
            print(f"[{pid}] 无校验器（跳过）")
            continue
        d = os.path.join(TD, pid)
        ins = sorted((f for f in os.listdir(d) if f.endswith(".in")), key=lambda x: int(x[:-3]))
        for f in ins:
            total_files += 1
            text = open(os.path.join(d, f)).read()
            try:
                checker(text, f, pid)
            except Exception as e:
                err(pid, f, f"校验器异常(格式与题面差异大): {e}")
            vspec = VALUE_SPECS.get(pid)
            if vspec:
                try:
                    vspec(text, f, pid)
                except Exception as e:
                    err(pid, f, f"值域校验异常: {e}")
    print()
    print(f"共检查 {len(CHECKERS)} 题 {total_files} 个测试点")
    if not report:
        print("全部通过，无结构问题")
        return
    print(f"发现问题 {len(report)} 题:")
    for pid in sorted(report, key=int):
        errs = report[pid]
        files = sorted({f for f, _ in errs})
        print(f"  [{pid}] {len(errs)} 处，涉及文件 {files[:6]}{'...' if len(files) > 6 else ''}")
        for f, msg in errs[:3]:
            print(f"      {f}: {msg}")
        if len(errs) > 3:
            print(f"      ...（共 {len(errs)} 条）")


if __name__ == "__main__":
    main()
