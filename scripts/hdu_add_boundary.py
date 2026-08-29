#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
HDU 边界/极端测试点补充：对审查发现缺边界的题，追加合法的边界测试点。
所有 .out 一律用 Solutions_For_HDU 标程计算；追加后重建 <pid>.zip。
每题带 presence 检查，已覆盖的边界不重复添加。
"""
import json, os, subprocess, tempfile, shutil, zipfile, io, heapq

ROOT = "/Users/hebicheng/workspace/OJ-New"
REF = os.path.join(ROOT, "problems/Solutions_For_HDU")
TD = os.path.join(ROOT, "problems/testdata/hdu")
JH = "/opt/homebrew/Cellar/openjdk@21/21.0.11/libexec/openjdk.jdk/Contents/Home"
BIN = tempfile.mkdtemp(prefix="_hdubnd_")
_refs = {}

ADDED = []   # (pid, file, note)
SKIPPED = []  # (pid, note)


def ref_of(pid):
    if pid in _refs:
        return _refs[pid]
    src = os.path.join(REF, pid + ".cpp")
    jsrc = os.path.join(REF, pid + ".java")
    if os.path.exists(src):
        out = os.path.join(BIN, pid)
        for std in ("c++17", "c++14"):
            r = subprocess.run(["g++", "-O2", "-std=" + std, "-o", out, src],
                               capture_output=True, text=True)
            if r.returncode == 0:
                _refs[pid] = ("cpp", out)
                return _refs[pid]
        raise RuntimeError(pid + " " + r.stderr[-300:])
    d = os.path.join(BIN, "j" + pid)
    if not os.path.exists(os.path.join(d, "Main.class")):
        os.makedirs(d, exist_ok=True)
        shutil.copy(jsrc, os.path.join(d, "Main.java"))
        subprocess.run([JH + "/bin/javac", "-d", d, os.path.join(d, "Main.java")],
                       check=True, capture_output=True)
    _refs[pid] = ("java", d)
    return _refs[pid]


def run_ref(pid, inp):
    kind, path = ref_of(pid)
    if kind == "cpp":
        r = subprocess.run([path], input=inp.encode(), capture_output=True, timeout=60)
    else:
        r = subprocess.run([JH + "/bin/java", "-cp", path, "Main"],
                           input=inp.encode(), capture_output=True, timeout=60)
    if r.returncode != 0:
        raise RuntimeError(f"{pid} ref crashed rc={r.returncode} on {inp[:60]!r}: {r.stderr[-200:]}")
    return r.stdout.decode()


def norm(s):
    return "\n".join(x.rstrip() for x in s.replace("\r\n", "\n").split("\n")).rstrip("\n")


def texts_of(pid):
    d = os.path.join(TD, pid)
    return [open(os.path.join(d, f)).read() for f in
            sorted([f for f in os.listdir(d) if f.endswith(".in")], key=lambda x: int(x[:-3]))]


def add(pid, text, note, only_if_missing=None):
    """only_if_missing: callable(texts)->bool，True 表示已覆盖、跳过。"""
    if only_if_missing and only_if_missing(texts_of(pid)):
        SKIPPED.append((pid, note))
        return
    d = os.path.join(TD, pid)
    idx = max(int(f[:-3]) for f in os.listdir(d) if f.endswith(".in")) + 1
    out = norm(run_ref(pid, text)) + "\n"
    open(os.path.join(d, f"{idx}.in"), "w").write(norm(text) + "\n")
    open(os.path.join(d, f"{idx}.out"), "w").write(out)
    ADDED.append((pid, f"{idx}", note))


def rebuild_zip(pid):
    d = os.path.join(TD, pid)
    ins = sorted([f for f in os.listdir(d) if f.endswith(".in")], key=lambda x: int(x[:-3]))
    bio = io.BytesIO()
    with zipfile.ZipFile(bio, "w", zipfile.ZIP_DEFLATED) as zf:
        for f in ins:
            for ext in (".in", ".out"):
                fn = f[:-3] + ext
                zf.writestr(fn, open(os.path.join(d, fn)).read())
    open(os.path.join(d, pid + ".zip"), "wb").write(bio.getvalue())


def is_prime(x):
    if x < 2:
        return False
    i = 2
    while i * i <= x:
        if x % i == 0:
            return False
        i += 1
    return True


def main():
    # ---- 2000 重复字符 ----
    add("2000", "aaa\nzzz\nAAA\nmmm\n", "三字符重复边界",
        only_if_missing=lambda ts: any(t.strip() and all(len(l) == 3 and len(set(l)) == 1 for l in t.strip().split("\n")[:1]) for t in ts))

    # ---- 2004 成绩边界 0/100/101/负数 ----
    def _2004(ts):
        vals = set(int(x) for t in ts for x in t.split())
        return {0, 100, 101, -1} <= vals
    add("2004", "0\n59\n60\n100\n101\n-1\n", "等级分界 0/59/60/100/101/负数", only_if_missing=_2004)

    # ---- 2005 闰年 2/29、年末 ----
    add("2005", "2000/2/29\n2004/12/31\n1985/1/1\n", "闰年与年末日期",
        only_if_missing=lambda ts: any("2/29" in t for t in ts))

    # ---- 2008 n=99 ----
    add("2008", "99\n" + " ".join(["-2.5", "0", "3.75"] * 33) + "\n0\n", "n=99 上界含零",
        only_if_missing=lambda ts: any(int(t.split()[0]) == 99 for t in ts if t.split() and t.split()[0].lstrip('-').isdigit()))

    # ---- 2011 n=999 ----
    add("2011", "5\n999 998 500 2 1\n", "n=999 上界",
        only_if_missing=lambda ts: any("999" in t.split() for t in ts))

    # ---- 2013 n=29 ----
    add("2013", "29\n2\n", "n 上界 29 / 下界 2",
        only_if_missing=lambda ts: any("29" in t.split() for t in ts))

    # ---- 2014 n=100 ----
    add("2014", "100\n" + " ".join(["0", "100"] + [str(10 + (i * 7) % 89) for i in range(98)]) + "\n",
        "评委数 n=100 上界含 0/100 分",
        only_if_missing=lambda ts: any(t.split()[0] == "100" for t in ts if t.split()))

    # ---- 2015 n=100 ----
    add("2015", "100 1\n100 100\n100 3\n", "数列长度 n=100、m=1/n/m",
        only_if_missing=lambda ts: any("100" in t.split() for t in ts))

    # ---- 2018 n=54 ----
    add("2018", "54\n1\n0\n", "n 上界 54 / 下界 1",
        only_if_missing=lambda ts: any("54" in t.split() for t in ts))

    # ---- 2021 n=99 ----
    add("2021", "99\n" + " ".join([str(1 + (i * 5) % 998) for i in range(99)]) + "\n0\n",
        "n=99 上界", only_if_missing=lambda ts: any(t.split()[0] == "99" for t in ts if t.split()))

    # ---- 2022 32 位分数极值 ----
    def _2022(ts):
        return any(abs(int(x)) >= 2147483647 for t in ts for x in t.split() if x.lstrip('-').isdigit())
    add("2022", "1 2\n-2147483648 2147483647\n", "32位分数极值 INT_MIN/INT_MAX", only_if_missing=_2022)

    # ---- 2023 n=50 m=5 ----
    def _2023(ts):
        return any(t.split()[:2] == ["50", "5"] for t in ts if len(t.split()) >= 2)
    add("2023", "50 5\n" + "\n".join(" ".join(str((i * 7 + j * 13) % 101) for j in range(5)) for i in range(50)) + "\n",
        "n=50 m=5 上界", only_if_missing=_2023)

    # ---- 2024 长度 50 标识符 ----
    def _2024(ts):
        return any(any(len(l) >= 50 for l in t.split("\n")) for t in ts)
    add("2024", "4\n" + "a" * 50 + "\n" + "9" + "b" * 49 + "\n" + "_x" * 25 + "\n" + "a" * 49 + "9\n",
        "长度 50 合法/非法标识符", only_if_missing=_2024)

    # ---- 2025 长度 100 全同最大字母 ----
    def _2025(ts):
        return any(len(l.strip()) >= 100 for t in ts for l in t.split("\n"))
    add("2025", "z" * 100 + "\nazZ" * 33 + "a\n", "长度100/全同最大字母", only_if_missing=_2025)

    # ---- 2026 长度 100 句子 ----
    add("2026", " ".join(["ab", "cd"] * 24) + " x\n", "长度100 句子",
        only_if_missing=_2025)

    # ---- 2027 长度 100 元音全类 ----
    add("2027", "1\n" + "aeiouAEIOU" * 10 + "\n", "长度100 大小写元音",
        only_if_missing=_2025)

    # ---- 2028 n=1、LCM 接近 32 位上界 ----
    def _2028(ts):
        vals = [int(x) for t in ts for x in t.split()]
        return any(v > 40000 for v in vals)
    p = 46337
    while not (is_prime(p) and is_prime(2147483647 // p)):
        p -= 1
    q = 2147483647 // p
    add("2028", f"2\n{p} {q}\n1\n2147483647\n", f"n=1 与 LCM≈2^31 ({p}×{q})", only_if_missing=_2028)

    # ---- 2029 长回文（奇数长）----
    def _2029(ts):
        return any(len(l.strip()) >= 60 for t in ts for l in t.split("\n")[1:])
    half = "abcdefg" * 7
    add("2029", "2\n" + half + "x" + half[::-1] + "\nabxba\n", "长奇回文/短回文", only_if_missing=_2029)

    # ---- 2031 32位极值进制转换 ----
    def _2031(ts):
        vals = [int(x) for t in ts for x in t.split()]
        return any(v >= 2147483646 or v <= -2147483647 for v in vals)
    add("2031", "2147483647 10\n-2147483648 10\n2147483647 2\n-2147483648 2\n0 7\n",
        "N=±INT 极值、R=2/7/10、N=0", only_if_missing=_2031)

    # ---- 2032 n=30 / n=1 ----
    def _2032(ts):
        vals = [int(x) for t in ts for x in t.split()]
        return 30 in vals
    add("2032", "30\n1\n", "层数上界 30 / 下界 1", only_if_missing=_2032)

    # ---- 2033 进位边界 ----
    def _2033(ts):
        return any("59 59 59" in t for t in ts)
    add("2033", "4\n0 0 59 0 0 59\n23 59 59 23 59 59\n0 0 1 0 0 59\n11 11 11 12 12 12\n",
        "秒/分/时进位边界", only_if_missing=_2033)

    # ---- 2034 空结果 NULL / n=0 / 全删 ----
    def _2034(ts):
        outs = None
        return any("NULL" in t for t in ts)
    add("2034", "2 3 1 2 1 2 3\n0 2 8 9\n3 3 1 2 3 4 5 6\n0 0\n",
        "A-B 空集 NULL、n=0、子集全删", only_if_missing=_2034)

    # ---- 2036 n=100 凸多边形 ----
    def _2036(ts):
        return any(int(t.split()[0]) >= 90 for t in ts if t.split() and t.split()[0].isdigit())
    import math
    R = 1000000
    pts = [(int(round(R * math.cos(2 * math.pi * i / 100))), int(round(R * math.sin(2 * math.pi * i / 100)))) for i in range(100)]
    big = "100 " + " ".join(f"{x} {y}" for x, y in pts)
    add("2036", big + "\n3 0 0 4 0 0 3\n", "n=100 上界凸多边形 + 三角形", only_if_missing=_2036)

    # ---- 2037 n=100 区间 ----
    def _2037(ts):
        return any(t.split()[0] == "100" for t in ts if t.split())
    ivs = ["1 2", "2 3", "3 4"] + [f"{10 + i * 2 % 90} {20 + i * 3 % 95}" for i in range(94)] + ["1 100"]
    add("2037", "100\n" + "\n".join(ivs) + "\n0\n", "n=100 上界含相接区间", only_if_missing=_2037)

    # ---- 2039 三角形退化边界 ----
    def _2039(ts):
        return any("999 999 999" in t for t in ts)
    add("2039", "6\n1 1 1\n999 999 999\n1 1 2\n1 2 3\n499 500 999\n2 3 4\n",
        "等边/上界/退化 a+b==c", only_if_missing=_2039)

    # ---- 2040 大亲和数对 / NO 边界 ----
    def _2040(ts):
        return any("66928" in t for t in ts)
    add("2040", "4\n66928 66992\n1 1\n600000 599999\n220 284\n",
        "大亲和数对 66928/66992、NO 边界", only_if_missing=_2040)

    # ---- 2043 密码长度边界 7/8/16/17/50 ----
    def _2043(ts):
        lens = [len(l.strip()) for t in ts for l in t.split("\n")[1:] if l.strip() and l.strip() != "#"]
        return 50 in lens and 16 in lens
    pw = ["Aa1~Aa1",          # 7 (不足8) NO
          "Aa1~Aa1!",         # 8 YES
          "Aa1~Aa1!Bb2@Bb2#",  # 16 YES
          "Aa1~Aa1!Bb2@Bb2#C",  # 17 NO
          "Aa1~Bb2@Cc3#Dd4$Ee5%Ff6^Gg7&",  # 29 NO(>16)
          "abcde" * 10 + "f"]  # 51? -> 50 只有小写 NO
    pw[5] = ("a" * 50)
    add("2043", str(len(pw)) + "\n" + "\n".join(pw) + "\n", "密码长度 7/8/16/17/29/50 边界", only_if_missing=_2043)

    # ---- 2044 (1,2) 下界 ----
    add("2044", "1\n1 2\n", "a=1,b=2 下界",
        only_if_missing=lambda ts: any(l.strip() == "1 2" for t in ts for l in t.split("\n")))

    # ---- 2047 n=39 ----
    add("2047", "39\n", "n 上界 39",
        only_if_missing=lambda ts: any("39" in t.split() for t in ts))

    # ---- 2049 (20,20)/(20,2) ----
    def _2049(ts):
        return any("20 20" in t for t in ts)
    add("2049", "2\n20 20\n20 2\n", "N=M=20 与 M 下界 2", only_if_missing=_2049)

    # ---- 2050 n=10000 ----
    add("2050", "10000\n1\n", "折线数上界 10000 / 下界 1",
        only_if_missing=lambda ts: any("10000" in t.split() for t in ts))

    # ---- 2051 n=999 ----
    add("2051", "999\n1\n", "n 上界 999 / 下界 1",
        only_if_missing=lambda ts: any("999" in t.split() for t in ts))

    # ---- 2052 (74,74)/(1,1) ----
    def _2052(ts):
        return any("74 74" in t for t in ts)
    add("2052", "74 74\n1 1\n", "宽高上界/下界", only_if_missing=_2052)

    # ---- 2053 n=100000 ----
    add("2053", "100000\n1\n", "n 上界 100000 / 下界 1",
        only_if_missing=lambda ts: any("100000" in t.split() for t in ts))

    # ---- 2054 大数/前导零/正负号 ----
    def _2054(ts):
        return any(len(x) > 12 for t in ts for x in t.split())
    add("2054", "1.0 1\n00123.4500 123.45\n0.0 0\n123456789012345678901234567890.5 123456789012345678901234567890.50\n+1.5 1.5\n-0 0\n1.0 1.1\n",
        "大数十进制等价/前导零/符号/NO", only_if_missing=_2054)

    # ---- 2056 相切矩形面积 0 ----
    def _2056(ts):
        return any("6.00" in t or "6 6" in t for t in ts)
    add("2056", "1.00 1.00 6.00 6.00 6.00 1.00 11.00 6.00\n1.00 1.00 5.00 5.00 2.00 2.00 6.00 6.00\n1.00 1.00 2.00 2.00 3.00 3.00 4.00 4.00\n",
        "共边相切(面积0)/相交/相离", only_if_missing=_2056)

    # ---- 2057 14位十六进制 / 小写 / +0 ----
    def _2057(ts):
        return any("F" * 10 in t for t in ts)
    add("2057", "+FFFFFFFFFFFFFF -1\n+0 -0\n+abcdef ABCDEF\n", "14位十六进制极值/小写/零", only_if_missing=_2057)

    # ---- 2058 N,M 上界 1e9（复杂度压力点）----
    def _2058(ts):
        return any("1000000000" in t for t in ts)
    add("2058", "1000000000 1000000000\n1000000000 1\n1 1\n0 0\n", "N,M=1e9 极值/单元素", only_if_missing=_2058)

    # ---- 2059 L 极值 + N=100 ----
    def _2059(ts):
        return any(int(x) > 1e8 for t in ts for x in t.split() if x.isdigit())
    L = 2000000000
    st = sorted(__import__("random").Random(7).sample(range(1, L), 100))
    add("2059", f"{L}\n100 1000000000 5\n100 200 50\n" + " ".join(map(str, st)) + "\n",
        "L=2e9 极值、N=100 上界", only_if_missing=_2059)

    # ---- 2062 n=20 m 极值 ----
    def _2062(ts):
        return any(t.split()[0] == "20" for t in ts if t.split())
    from math import comb, factorial
    t20 = sum(comb(20, j) * factorial(j) for j in range(1, 21))
    add("2062", f"20 1\n20 {t20}\n20 {t20 - 1}\n", f"n=20 m=1/m=t20={t20}", only_if_missing=_2062)

    # ---- 2063 规模上界（复杂度压力点）----
    def _2063(ts):
        return any(int(t.split()[0]) >= 1000 for t in ts if t.split() and t.split()[0].isdigit())
    rnd = __import__("random").Random(11)
    pairs = [f"{rnd.randint(1, 500)} {rnd.randint(1, 500)}" for _ in range(1000)]
    add("2063", "1000 500 500\n" + "\n".join(pairs) + "\n0\n", "K=1000 N=M=500 上界", only_if_missing=_2063)

    # ---- 2064 n=35 ----
    add("2064", "35\n1\n", "n 上界 35 / 下界 1",
        only_if_missing=lambda ts: any("35" in t.split() for t in ts))

    # ---- 2067 n=35 ----
    add("2067", "35\n1\n-1\n", "n 上界 35 / 下界 1",
        only_if_missing=lambda ts: any(l.strip() == "35" for t in ts for l in t.split("\n")))

    # ---- 2068 n=25 ----
    add("2068", "25\n1\n0\n", "n 上界 25 / 下界 1",
        only_if_missing=lambda ts: any(l.strip() == "25" for t in ts for l in t.split("\n")))

    # ---- 2071 n=100 ----
    def _2071(ts):
        return any(t.split()[0] == "100" for t in ts if t.split())
    add("2071", "2\n100\n" + " ".join(f"{150 + (i * 13) % 50}.{i % 100:02d}" for i in range(100)) + "\n3\n170.00 170.00 170.00\n",
        "n=100 上界/等高边界", only_if_missing=_2071)

    # ---- 2074 n=1 / n=79 ----
    def _2074(ts):
        return any("79" in t.split() for t in ts)
    add("2074", "2\n1 B A\n79 B A\n", "n 下界 1 / 上界 79", only_if_missing=_2074)

    # ---- 2075 A,B 接近 1e9 ----
    def _2075(ts):
        return any(int(x) > 900000000 for t in ts for x in t.split() if x.isdigit())
    add("2075", "3\n999999999 999999999\n999999937 3\n999999936 3\n", "A,B≈1e9 整除边界", only_if_missing=_2075)

    # ---- 2076 时钟角边界 ----
    def _2076(ts):
        return any(l.strip() == "0 0 0" for t in ts for l in t.split("\n"))
    add("2076", "4\n0 0 0\n23 59 59\n12 0 0\n6 0 0\n", "0点/深夜/整点重合与相反", only_if_missing=_2076)

    # ---- 2082 全 0 / 全 20 ----
    def _2082(ts):
        return any("20 " * 26 in t for t in ts)
    add("2082", "2\n" + " ".join(["20"] * 26) + "\n" + " ".join(["0"] * 26) + "\n",
        "计数上界全20/全0(空组合)", only_if_missing=_2082)

    # ---- 2083 N=500 / 坐标 10000 ----
    def _2083(ts):
        vals = [int(x) for t in ts for x in t.split()]
        return 500 in vals and 10000 in vals
    rnd = __import__("random").Random(13)
    coords = [rnd.randint(1, 9999) for _ in range(498)] + [1, 10000]
    add("2083", "2\n500\n" + " ".join(map(str, coords)) + "\n1\n10000\n",
        "N=500 上界/坐标 10000 极值", only_if_missing=_2083)

    # ---- 2084 N=100 数塔 ----
    def _2084(ts):
        return any(t.split()[0] == "100" for t in ts if t.split())
    rnd = __import__("random").Random(17)
    rows = [str(rnd.randint(0, 99))]
    for i in range(2, 101):
        rows.append(" ".join(str(rnd.randint(0, 99)) for _ in range(i)))
    add("2084", "2\n100\n" + "\n".join(rows) + "\n1\n0\n", "数塔高度 100 上界/单格 0", only_if_missing=_2084)

    # ---- 2085 n=33 ----
    add("2085", "33\n0\n-1\n", "n 上界 33 / 下界 0",
        only_if_missing=lambda ts: any(l.strip() == "33" for t in ts for l in t.split("\n")))

    # ---- 2086 n=3000（复杂度压力点）----
    def _2086(ts):
        return any(t.split()[0] == "3000" for t in ts if t.split())
    rnd = __import__("random").Random(19)
    cs = "\n".join(f"{rnd.randint(1, 9999) / 100:.2f}" for _ in range(3000))
    add("2086", f"3000\n50.00 25.00\n{cs}\n", "n=3000 上界", only_if_missing=_2086)

    # ---- 2087 长度 1000 匹配边界 ----
    def _2087(ts):
        return any(len(l.split(" ")[0]) >= 900 for t in ts for l in t.split("\n") if l.strip() and l.strip() != "#")
    add("2087", "a" * 999 + "b ab\n" + "a" * 1000 + " ab\nabc abcd\n# \n",
        "布条 1000 上界/模式比布条长", only_if_missing=_2087)

    # ---- 2089 区间上界 1e6-1 ----
    def _2089(ts):
        return any("999999" in t for t in ts)
    add("2089", "1 999999\n999999 999999\n0 0\n", "n,m 上界 999999", only_if_missing=_2089)

    # ---- 2091 n=1 / n=40 ----
    def _2091(ts):
        return any(l.strip() == "X 40" or l.strip() == "Y 40" for t in ts for l in t.split("\n"))
    add("2091", "X 1\nY 40\n@\n", "高下界 1 / 上界 40", only_if_missing=_2091)

    # ---- 2092 极值 ----
    def _2092(ts):
        vals = [int(x) for t in ts for x in t.split()]
        return max((abs(v) for v in vals), default=0) > 9000
    add("2092", "9999 9998\n-9998 -9999\n0 5\n0 0\n", "和/积极值与无解边界", only_if_missing=_2092)

    # ---- 2093 规模 12 题 + 并列排名 ----
    def _2093(ts):
        return any(t.split()[0] == "12" for t in ts if t.split())
    rnd = __import__("random").Random(23)
    lines = ["12 20"]
    for i in range(40):
        cells = []
        for j in range(12):
            r = rnd.random()
            if r < 0.35:
                cells.append("0")
            elif r < 0.5:
                cells.append(str(-rnd.randint(1, 99)))
            elif r < 0.9:
                cells.append(str(rnd.randint(1, 999)))
            else:
                cells.append(f"{rnd.randint(1, 999)}({rnd.randint(1, 9)})")
        # 前 20 人完全并列：全 0
        if i < 20:
            cells = ["0"] * 12
        lines.append(f"user{i:06d}\t" + "\t".join(cells))
    add("2093", "\n".join(lines) + "\n", "12题40人含20人完全并列", only_if_missing=_2093)

    # ---- 2094 n=999 大选手群 ----
    def _2094(ts):
        return any(t.split()[0] == "999" for t in ts if t.split())
    pairs = [f"p0 p{i}" for i in range(1, 1000)]
    add("2094", "999\n" + "\n".join(pairs) + "\n2\nq p\nz p\n0\n",
        "单群 999 对/双冠军 No", only_if_missing=_2094)

    # ---- 2095 n=1 与 n=999999（复杂度压力点）----
    def _2095(ts):
        return any("999999" in t for t in ts)
    rnd = __import__("random").Random(29)
    nums = []
    for i in range(499999):
        v = rnd.randint(1, 2**31 - 2)
        nums += [v, v]
    nums.append(13)
    rnd.shuffle(nums)
    add("2095", "1\n7\n999999\n" + " ".join(map(str, nums)) + "\n0\n",
        "n=1 下界 / n=999999 上界异或唯一值", only_if_missing=_2095)

    # ---- 2096 int 极值 ----
    def _2096(ts):
        return any(int(x) > 2 * 10**9 for t in ts for x in t.split() if x.lstrip('-').isdigit())
    add("2096", "2\n2147483647 2147483647\n2147483640 2000000000\n", "A,B=INT 极值", only_if_missing=_2096)

    # ---- 2097 1000/9999 ----
    def _2097(ts):
        vals = [int(x) for t in ts for x in t.split()]
        return 1000 in vals and 9999 in vals
    add("2097", "1000\n9999\n0\n", "四位上下界 1000/9999", only_if_missing=_2097)

    # ---- 2098 4/6 无解与 10000 上界 ----
    def _2098(ts):
        vals = [int(x) for t in ts for x in t.split()]
        return 10000 in vals and 4 in vals
    add("2098", "4\n6\n8\n9998\n10000\n0\n", "无解 4/6、上界 9998/10000", only_if_missing=_2098)

    # ---- 2099 a,b 上下界 ----
    def _2099(ts):
        return any("9999 99" in t for t in ts)
    add("2099", "9999 99\n1 11\n9999 11\n0 0\n", "a=9999 上界、b=11/99 边界", only_if_missing=_2099)

    # ---- 重建受影响 zip ----
    touched = sorted({pid for pid, _, _ in ADDED})
    for pid in touched:
        rebuild_zip(pid)
    print(f"新增 {len(ADDED)} 个测试点，涉及 {len(touched)} 题；跳过(已覆盖) {len(SKIPPED)} 项")
    for pid, f, note in ADDED:
        print(f"  + {pid}/{f}.in  {note}")
    for pid, note in SKIPPED:
        print(f"  = {pid} 已覆盖: {note}")


if __name__ == "__main__":
    main()
