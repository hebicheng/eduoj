#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
HDU testdata 结构问题修复（A/B/C 三类）：
  A. 计数行与数据量不符：2048/2041/2042/2050 全部非样例点重生成（结构合法+补边界）；
     2037 仅重生成 27.in（补齐 100 行并加终止符 0）。
  B. 2074 删除题面不存在的 '@' 终止行。
  C. 11 题缺终止行的文件补上终止行。
所有改动文件的 .out 用 Solutions_For_HDU 标程重算；逐题重建 zip。
写前备份到 problems/testdata/hdu/_backup_struct_<date>/。
"""
import json, os, random, shutil, subprocess, tempfile, zipfile, io

ROOT = "/Users/hebicheng/workspace/OJ-New"
REF = os.path.join(ROOT, "problems/Solutions_For_HDU")
TD = os.path.join(ROOT, "problems/testdata/hdu")
JH = "/opt/homebrew/Cellar/openjdk@21/21.0.11/libexec/openjdk.jdk/Contents/Home"
BIN = tempfile.mkdtemp(prefix="_hdustruct_")
STAMP = "20260829"
rng = random.Random(20260829)

A_PIDS = ["2048", "2041", "2042", "2050"]
B_PIDS = ["2074"]
C_PIDS = {  # pid -> 终止行
    "2012": "0 0", "2018": "0", "2035": "0 0", "2058": "0 0", "2063": "0",
    "2068": "0", "2089": "0 0", "2092": "0 0", "2097": "0", "2098": "0", "2099": "0 0",
}
ALL_PIDS = sorted(set(A_PIDS + B_PIDS + list(C_PIDS)), key=int)

_refs = {}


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
        r = subprocess.run([path], input=inp.encode(), capture_output=True, timeout=30)
    else:
        r = subprocess.run([JH + "/bin/java", "-cp", path, "Main"],
                           input=inp.encode(), capture_output=True, timeout=30)
    if r.returncode != 0:
        raise RuntimeError(f"{pid} ref rc={r.returncode} on {inp[:60]!r}")
    return r.stdout.decode()


def norm(s):
    return "\n".join(x.rstrip() for x in s.replace("\r\n", "\n").split("\n")).rstrip("\n")


def ddir(pid):
    return os.path.join(TD, pid)


def write_case(pid, idx, text):
    """写入指定编号的测试点，.out 用标程重算，返回 (in, out) 文本。"""
    out = norm(run_ref(pid, text)) + "\n"
    it = norm(text) + "\n"
    open(os.path.join(ddir(pid), f"{idx}.in"), "w").write(it)
    open(os.path.join(ddir(pid), f"{idx}.out"), "w").write(out)
    return it, out


def rebuild_zip(pid):
    d = ddir(pid)
    ins = sorted((f for f in os.listdir(d) if f.endswith(".in")), key=lambda x: int(x[:-3]))
    bio = io.BytesIO()
    with zipfile.ZipFile(bio, "w", zipfile.ZIP_DEFLATED) as zf:
        for f in ins:
            for ext in (".in", ".out"):
                fn = f[:-3] + ext
                zf.writestr(fn, open(os.path.join(d, fn)).read())
    open(os.path.join(d, pid + ".zip"), "wb").write(bio.getvalue())
    return len(ins)


# ---------- A 类生成器（结构合法 + 边界覆盖） ----------
def gen_2048(idx, count):
    # C 行 n，n∈[2,20]；不同文件覆盖边界 n=2/3/19/20
    special = {2: [2, 20], 3: [3, 19], 4: [2, 3, 19, 20], 5: [20, 2, 20, 2, 20]}.get(idx)
    vals = special if special else [rng.randint(2, 20) for _ in range(count)]
    return str(len(vals)) + "\n" + "\n".join(map(str, vals)) + "\n"


def gen_2041(idx, count):
    # N 行 M，M∈[1,40]
    special = {2: [40, 1], 3: [1, 2, 39, 40], 4: [40] * count}.get(idx)
    vals = special if special else [rng.randint(1, 40) for _ in range(count)]
    return str(len(vals)) + "\n" + "\n".join(map(str, vals)) + "\n"


def gen_2042(idx, count):
    # N 行 a，a∈[1,30]
    special = {2: [30, 1], 3: [1, 30, 15], 4: [30] * count}.get(idx)
    vals = special if special else [rng.randint(1, 30) for _ in range(count)]
    return str(len(vals)) + "\n" + "\n".join(map(str, vals)) + "\n"


def gen_2050(idx, count):
    # C 行 n，n∈[1,10000]
    special = {2: [10000, 1], 3: [1, 9999, 10000], 4: [10000] * count}.get(idx)
    vals = special if special else [rng.randint(1, 10000) for _ in range(count)]
    return str(len(vals)) + "\n" + "\n".join(map(str, vals)) + "\n"


def gen_2037_27():
    # n=100 行区间 + 终止 0；含相接区间与极端值
    ivs = ["1 2", "2 3", "3 4", "1 100", "99 100"] + \
          [f"{10 + i * 2 % 90} {20 + i * 3 % 95}" for i in range(95)]
    return "100\n" + "\n".join(ivs) + "\n0\n"


def main():
    # 备份
    bdir = os.path.join(TD, f"_backup_struct_{STAMP}")
    if not os.path.exists(bdir):
        os.makedirs(bdir)
        for pid in ALL_PIDS:
            shutil.copytree(ddir(pid), os.path.join(bdir, pid))
        print(f"已备份 {len(ALL_PIDS)} 题原数据 -> {bdir}")

    stats = {}
    # ---------- A 类 ----------
    for pid, gen in (("2048", gen_2048), ("2041", gen_2041), ("2042", gen_2042), ("2050", gen_2050)):
        d = ddir(pid)
        ins = sorted((f for f in os.listdir(d) if f.endswith(".in")), key=lambda x: int(x[:-3]))
        sample = "1"  # 1.in 为官方样例，保留
        count = 0
        for f in ins:
            idx = int(f[:-3])
            if str(idx) == sample:
                continue
            write_case(pid, idx, gen(idx, rng.randint(1, 8)))
            count += 1
        stats[pid] = f"重生成 {count} 个非样例点"
        print(f"[{pid}] {stats[pid]}", flush=True)

    # 2037 仅 27.in
    write_case("2037", 27, gen_2037_27())
    print("[2037] 重生成 27.in（100 行 + 终止 0）", flush=True)

    # ---------- B 类 2074 删 @ 行 ----------
    d = ddir("2074")
    removed = 0
    ins = sorted((f for f in os.listdir(d) if f.endswith(".in")), key=lambda x: int(x[:-3]))
    for f in ins:
        p = os.path.join(d, f)
        lines = open(p).read().split("\n")
        kept = [l for l in lines if l.strip() != "@"]
        if len(kept) != len(lines):
            removed += 1
            write_case("2074", int(f[:-3]), "\n".join(kept))
    print(f"[2074] 删除 @ 行 {removed} 个文件", flush=True)

    # ---------- C 类 补终止行 ----------
    for pid, term in C_PIDS.items():
        d = ddir(pid)
        ins = sorted((f for f in os.listdir(d) if f.endswith(".in")), key=lambda x: int(x[:-3]))
        fixed = 0
        for f in ins:
            p = os.path.join(d, f)
            text = open(p).read()
            ls = [l for l in text.split("\n") if l.strip() != ""] or [""]
            last = ls[-1].strip()
            if last != term:
                # 追加终止行（保留原有结尾换行风格）
                base = text.rstrip("\n")
                open(p, "w").write(base + "\n" + term + "\n")
                fixed += 1
        if fixed:
            # 终止行不影响输出，但统一重算保证一致
            for f in ins:
                idx = int(f[:-3])
                it = open(os.path.join(d, f)).read()
                write_case(pid, idx, it)
        stats[pid] = f"补终止行 {fixed} 个文件"
        print(f"[{pid}] {stats[pid]}", flush=True)

    # ---------- 重建 zip ----------
    for pid in ALL_PIDS:
        n = rebuild_zip(pid)
        print(f"[{pid}] zip 重建（{n} 个测试点）", flush=True)
    shutil.rmtree(BIN, ignore_errors=True)
    print("完成")


if __name__ == "__main__":
    main()
