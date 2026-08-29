#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
修复 HDU 7 道题的坏测试点（以 Solutions_For_HDU 标程为真实来源）：
  2059  部分 .out 为空        -> 全部 .out 按标程重算（.in 校验合法性后保留）
  2066  7 个点目的地不可达    -> 重造为可达图
  2069  .out 未计 100 枚上限  -> 全部 .out 按标程重算 + 补边界金额点
  2073  27.in 坐标 399>100   -> 重造合法边界点
  2080  27.in 零向量         -> 重造合法边界点
  2088  大量输入不满足整除前提 -> 除样例外全部重造
  2094  自匹配(胜者=败者)歧义 -> 重造为无自匹配、无环数据
并重建各题 <pid>.zip。
"""
import json, os, random, shutil, subprocess, tempfile, zipfile, heapq

ROOT = "/Users/hebicheng/workspace/OJ-New"
REF = os.path.join(ROOT, "problems/Solutions_For_HDU")
TD = os.path.join(ROOT, "problems/testdata/hdu")
VOL = os.path.join(ROOT, "problems/hdu_vol11.json")
JH = "/opt/homebrew/Cellar/openjdk@21/21.0.11/libexec/openjdk.jdk/Contents/Home"
BIN = tempfile.mkdtemp(prefix="_hdufix_")
rng = random.Random(20260828)


def compile_ref(pid):
    src = os.path.join(REF, pid + ".cpp")
    jsrc = os.path.join(REF, pid + ".java")
    if os.path.exists(src):
        out = os.path.join(BIN, pid)
        for std in ("c++17", "c++14"):
            r = subprocess.run(["g++", "-O2", "-std=" + std, "-o", out, src],
                               capture_output=True, text=True)
            if r.returncode == 0:
                return ("cpp", out)
        raise RuntimeError(pid + " cpp: " + r.stderr[-300:])
    d = os.path.join(BIN, "j" + pid)
    os.makedirs(d, exist_ok=True)
    shutil.copy(jsrc, os.path.join(d, "Main.java"))
    subprocess.run([JH + "/bin/javac", "-d", d, os.path.join(d, "Main.java")],
                   check=True, capture_output=True)
    return ("java", d)


def run(ref, inp):
    if ref[0] == "cpp":
        r = subprocess.run([ref[1]], input=inp.encode(), capture_output=True, timeout=20)
    else:
        r = subprocess.run([JH + "/bin/java", "-cp", ref[1], "Main"],
                           input=inp.encode(), capture_output=True, timeout=20)
    assert r.returncode == 0, (inp[:80], r.returncode, r.stderr[-200:])
    return r.stdout.decode()


def norm(s):
    return "\n".join(x.rstrip() for x in s.replace("\r\n", "\n").split("\n")).rstrip("\n")


def write_cases(pid, cases):
    """cases: [(in_text, out_text)]；写 k.in/k.out 并重建 zip。"""
    d = os.path.join(TD, pid)
    for f in os.listdir(d):
        if f.endswith(".in") or f.endswith(".out"):
            os.remove(os.path.join(d, f))
    buf = zipfile.ZipFile.__new__(zipfile.ZipFile)
    import io
    bio = io.BytesIO()
    with zipfile.ZipFile(bio, "w", zipfile.ZIP_DEFLATED) as zf:
        for i, (it, ot) in enumerate(cases, 1):
            it, ot = norm(it) + "\n", norm(ot) + "\n"
            open(os.path.join(d, f"{i}.in"), "w").write(it)
            open(os.path.join(d, f"{i}.out"), "w").write(ot)
            zf.writestr(f"{i}.in", it)
            zf.writestr(f"{i}.out", ot)
    open(os.path.join(d, pid + ".zip"), "wb").write(bio.getvalue())
    return len(cases)


# ---------- 2066：Dijkstra 校验/生成 ----------
def dijkstra_2066(n_nodes, edges, sources):
    g = [[] for _ in range(n_nodes + 1)]
    for a, b, t in edges:
        g[a].append((b, t)); g[b].append((a, t))
    INF = float("inf")
    dist = [INF] * (n_nodes + 1)
    pq = []
    for s in sources:
        dist[s] = 0; heapq.heappush(pq, (0, s))
    while pq:
        d, u = heapq.heappop(pq)
        if d > dist[u]: continue
        for v, w in g[u]:
            if d + w < dist[v]:
                dist[v] = d + w; heapq.heappush(pq, (dist[v], v))
    return dist


def gen_2066():
    n = rng.randint(5, 1000)
    T = rng.randint(1, min(3000, n * 3))
    edges = []
    # 先造连通骨架，再补随机边 -> 从源点出发的分量很大
    for v in range(2, n + 1):
        u = rng.randint(1, v - 1)
        edges.append((u, v, rng.randint(1, 1000)))
    for _ in range(T - (n - 1) if T > n - 1 else 0):
        a, b = rng.randint(1, n), rng.randint(1, n)
        if a != b:
            edges.append((a, b, rng.randint(1, 1000)))
    S = rng.randint(1, min(10, n))
    sources = rng.sample(range(1, n + 1), S)
    dist = dijkstra_2066(n, edges, sources)
    reach = [v for v in range(1, n + 1) if dist[v] < float("inf")]
    D = rng.randint(1, min(10, len(reach)))
    dests = rng.sample(reach, D)
    lines = [f"{len(edges)} {S} {D}"]
    for a, b, t in edges:
        lines.append(f"{a} {b} {t}")
    lines.append(" ".join(map(str, sources)))
    lines.append(" ".join(map(str, dests)))
    return "\n".join(lines) + "\n"


# ---------- 2088 ----------
def gen_2088_one():
    n = rng.randint(1, 50)
    hi = [rng.randint(1, 100) for _ in range(n)]
    # 调整最后一个高度使 sum % n == 0 且仍属 [1,100]
    r = sum(hi) % n
    if r:
        delta = n - r
        # 尝试给某个元素 +delta 或 -r，保持范围
        done = False
        for i in rng.sample(range(n), n):
            if hi[i] + delta <= 100:
                hi[i] += delta; done = True; break
            if hi[i] - r >= 1:
                hi[i] -= r; done = True; break
        assert done
    return n, hi


def gen_2088():
    k = rng.randint(1, 6)
    blocks = []
    for _ in range(k):
        n, hi = gen_2088_one()
        blocks.append(f"{n}\n" + " ".join(map(str, hi)))
    blocks.append("0")
    return "\n".join(blocks) + "\n"


# ---------- 2094 ----------
def gen_2094():
    groups = []
    for _ in range(rng.randint(1, 4)):
        style = rng.choice(["yes", "no2", "no_cycle_free"])
        names = [f"p{i}" for i in range(rng.randint(4, 40))]
        pairs = []
        if style == "yes":
            # 单冠军：链式 + 冠军额外战胜若干人，所有人(除冠军)都输过
            for i in range(1, len(names)):
                if rng.random() < 0.6:
                    pairs.append((names[rng.randrange(0, i)], names[i]))
            # 保证每个非冠军都输过
            lost = {b for _, b in pairs}
            for i in range(1, len(names)):
                if names[i] not in lost:
                    pairs.append((names[0], names[i]))
            pairs.append((names[0], names[1])) if not pairs else None
            pairs = [p for p in pairs if p[0] != p[1]]
            if not pairs:
                pairs = [(names[0], names[1])]
        else:
            # 两个从未输过的人 -> No；边只从低序指向高序，天然无环
            half = len(names) // 2
            for i in range(1, len(names)):
                u = rng.randrange(0, max(1, half if i >= half else i))
                if u != i and u < i:
                    pairs.append((names[u], names[i]))
            if not pairs:
                pairs = [(names[0], names[1])]
        n = len(pairs)
        body = [str(n)] + [f"{a} {b}" for a, b in pairs]
        groups.append("\n".join(body))
    groups.append("0")
    return "\n".join(groups) + "\n"


def check_2094_acyclic(text):
    """校验一组 2094 输入：无自匹配、无环（按组）。"""
    toks = text.split()
    i = 0
    while i < len(toks):
        n = int(toks[i]); i += 1
        if n == 0:
            return True
        edges = []
        names = set()
        for _ in range(n):
            a, b = toks[i], toks[i + 1]; i += 2
            if a == b:
                return False
            edges.append((a, b)); names.add(a); names.add(b)
        # 拓扑排序查环
        indeg = {x: 0 for x in names}
        adj = {x: [] for x in names}
        for a, b in edges:
            adj[a].append(b); indeg[b] += 1
        q = [x for x in names if indeg[x] == 0]
        seen = 0
        while q:
            u = q.pop(); seen += 1
            for v in adj[u]:
                indeg[v] -= 1
                if indeg[v] == 0:
                    q.append(v)
        if seen != len(names):
            return False
    return False


def gen_2059():
    N = rng.choice([0, 1, 2, rng.randint(3, 100)])
    L = max(rng.randint(10, 100000), N + 2)
    C = rng.randint(1, L)
    T = rng.randint(0, 100)
    VR = rng.randint(1, 1000)
    VT1 = rng.randint(1, 1000)
    VT2 = rng.randint(1, max(1, VT1))
    stations = sorted(rng.sample(range(1, L), N)) if N > 0 else []
    lines = [str(L), f"{N} {C} {T}", f"{VR} {VT1} {VT2}"]
    if N:
        lines.append(" ".join(map(str, stations)))
    return "\n".join(lines) + "\n"


def main():
    vol = {p["originId"]: p for p in json.load(open(VOL))}

    # ===== 2059 / 2069：.in 校验后保留，.out 全部重算 =====
    # 2059 校验
    d = os.path.join(TD, "2059")
    ins = sorted([f for f in os.listdir(d) if f.endswith(".in")], key=lambda x: int(x[:-3]))
    bad_2059 = []
    for f in ins:
        toks = list(map(int, open(os.path.join(d, f)).read().split()))
        i = 0
        ok = True
        while i < len(toks):
            L = toks[i]; N, C, T = toks[i+1:i+4]; VR, VT1, VT2 = toks[i+4:i+7]
            i += 7
            st = toks[i:i+N]; i += N
            if not (L >= 1 and 0 <= N <= 100 and C >= 0 and T >= 0 and VR >= 1 and VT1 >= 1 and VT2 >= 1) \
               or not all(0 < st[k] < st[k+1] < L for k in range(N - 1)) \
               or (N >= 1 and not (0 < st[0] < L)):
                ok = False; break
        if not ok:
            bad_2059.append(f)
    for f in bad_2059:
        open(os.path.join(d, f), "w").write(gen_2059())
    print(f"2059 .in 合法性检查完成, 替换非法文件 {bad_2059}")

    # 2069 校验 + 边界补点
    d = os.path.join(TD, "2069")
    ins = sorted([f for f in os.listdir(d) if f.endswith(".in")], key=lambda x: int(x[:-3]))
    vals_seen = set()
    for f in ins:
        vals = list(map(int, open(os.path.join(d, f)).read().split()))
        assert all(0 <= v <= 250 for v in vals), f
        vals_seen.update(vals)
    need = {0, 1, 100, 101, 250} - vals_seen
    print(f"2069 .in 合法; 缺边界值: {sorted(need)}")
    if need:
        # 用一个边界文件替换最大的一个普通随机点（保持文件数不变）
        boundary = sorted(need)
        f = ins[-1]
        open(os.path.join(d, f), "w").write("\n".join(map(str, boundary)) + "\n")
        print(f"  用 {boundary} 替换 {f}")

    for pid in ("2059", "2069"):
        ref = compile_ref(pid)
        d = os.path.join(TD, pid)
        ins = sorted([f for f in os.listdir(d) if f.endswith(".in")], key=lambda x: int(x[:-3]))
        for f in ins:
            it = open(os.path.join(d, f)).read()
            open(os.path.join(d, f[:-3] + ".out"), "w").write(norm(run(ref, it)) + "\n")
        print(f"{pid}: {len(ins)} 个 .out 已按标程重算")

    # ===== 2066：替换不可达点，全部 .out 重算 =====
    pid = "2066"; ref = compile_ref(pid)
    d = os.path.join(TD, pid)
    ins = sorted([f for f in os.listdir(d) if f.endswith(".in")], key=lambda x: int(x[:-3]))
    replaced = 0
    for f in ins:
        it = open(os.path.join(d, f)).read()
        toks = list(map(int, it.split()))
        T, S, D = toks[0:3]
        edges = [(toks[3 + 3*i], toks[4 + 3*i], toks[5 + 3*i]) for i in range(T)]
        pos = 3 + 3*T
        sources = toks[pos:pos+S]; dests = toks[pos+S:pos+S+D]
        assert all(1 <= a <= 1000 and 1 <= b <= 1000 for a, b, _ in edges), f
        n_nodes = 1000
        dist = dijkstra_2066(n_nodes, edges, sources)
        if any(dist[v] == float("inf") for v in dests):
            nit = gen_2066()
            open(os.path.join(d, f), "w").write(nit)
            replaced += 1
        # 重算 .out
        it = open(os.path.join(d, f)).read()
        open(os.path.join(d, f[:-3] + ".out"), "w").write(norm(run(ref, it)) + "\n")
    print(f"2066: 替换不可达点 {replaced} 个, .out 已重算")

    # ===== 2073：校验 + 重造 27.in =====
    pid = "2073"; ref = compile_ref(pid)
    d = os.path.join(TD, pid)
    ins = sorted([f for f in os.listdir(d) if f.endswith(".in")], key=lambda x: int(x[:-3]))
    bad = []
    for f in ins:
        toks = list(map(int, open(os.path.join(d, f)).read().split()))
        N = toks[0]; rest = toks[1:]
        ok = (N <= 100 and len(rest) == 4 * N and
              all(0 <= v <= 100 for v in rest))
        if not ok:
            bad.append(f)
    print(f"2073: 非法输入文件: {bad}")
    for f in bad:
        lines = [str(100)]
        # 边界：同点、最大坐标(100,100)、对角往返、轴向
        lines += ["0 0 0 0", "0 0 100 100", "100 100 0 0", "0 0 100 0", "0 0 0 100",
                  "7 13 99 100", "100 0 0 100", "50 50 50 50"]
        for _ in range(100 - 8):
            c = [rng.randint(0, 100) for _ in range(4)]
            lines.append(" ".join(map(str, c)))
        open(os.path.join(d, f), "w").write("\n".join(lines) + "\n")
        open(os.path.join(d, f[:-3] + ".out"), "w").write(norm(run(ref, open(os.path.join(d, f)).read())) + "\n")
    # 其余 .out 一并重算保持一致
    for f in ins:
        if f in bad: continue
        it = open(os.path.join(d, f)).read()
        open(os.path.join(d, f[:-3] + ".out"), "w").write(norm(run(ref, it)) + "\n")
    print("2073: .out 已重算")

    # ===== 2080：校验 + 重造含零向量的文件 =====
    pid = "2080"; ref = compile_ref(pid)
    d = os.path.join(TD, pid)
    ins = sorted([f for f in os.listdir(d) if f.endswith(".in")], key=lambda x: int(x[:-3]))
    bad = []
    for f in ins:
        toks = list(map(float, open(os.path.join(d, f)).read().split()))
        T = int(toks[0]); rest = toks[1:]
        ok = len(rest) == 4 * T and all(-10000 <= v <= 10000 for v in rest)
        if ok:
            for i in range(T):
                x1, y1, x2, y2 = rest[4*i:4*i+4]
                if (x1 == 0 and y1 == 0) or (x2 == 0 and y2 == 0):
                    ok = False; break
        if not ok:
            bad.append(f)
    print(f"2080: 非法输入文件: {bad}")
    for f in bad:
        lines = ["6",
                 "1 0 0 1",      # 90
                 "1 0 -1 0",     # 180
                 "1 0 1 0",      # 0
                 "10000 0 -10000 0",
                 "0 10000 10000 0",
                 "0.5 0.5 0.5 -0.5"]
        open(os.path.join(d, f), "w").write("\n".join(lines) + "\n")
        open(os.path.join(d, f[:-3] + ".out"), "w").write(norm(run(ref, open(os.path.join(d, f)).read())) + "\n")
    for f in ins:
        if f in bad: continue
        it = open(os.path.join(d, f)).read()
        open(os.path.join(d, f[:-3] + ".out"), "w").write(norm(run(ref, it)) + "\n")
    print("2080: .out 已重算")

    # ===== 2088：保留 1(样例)，其余重造 =====
    pid = "2088"; ref = compile_ref(pid)
    d = os.path.join(TD, pid)
    ins = sorted([f for f in os.listdir(d) if f.endswith(".in")], key=lambda x: int(x[:-3]))
    sample_in = open(os.path.join(d, "1.in")).read()
    sample_out = norm(run(ref, sample_in))
    cases = [(sample_in, sample_out)]
    for _ in range(len(ins) - 1):
        it = gen_2088()
        cases.append((it, norm(run(ref, it))))
    n = write_cases(pid, cases)
    print(f"2088: 重造 {n} 个用例（含样例）")

    # ===== 2094：校验旧点，替换违规者 =====
    pid = "2094"; ref = compile_ref(pid)
    d = os.path.join(TD, pid)
    ins = sorted([f for f in os.listdir(d) if f.endswith(".in")], key=lambda x: int(x[:-3]))
    replaced = 0
    for f in ins:
        it = open(os.path.join(d, f)).read()
        if not check_2094_acyclic(it):
            for _ in range(50):
                nit = gen_2094()
                if check_2094_acyclic(nit):
                    break
            else:
                raise RuntimeError("gen_2094 failed")
            open(os.path.join(d, f), "w").write(nit)
            replaced += 1
        it = open(os.path.join(d, f)).read()
        open(os.path.join(d, f[:-3] + ".out"), "w").write(norm(run(ref, it)) + "\n")
    print(f"2094: 替换 {replaced} 个文件, .out 已重算")

    # ===== 重建 zip =====
    import io
    for pid in ("2059", "2066", "2069", "2073", "2080", "2094"):
        d = os.path.join(TD, pid)
        ins = sorted([f for f in os.listdir(d) if f.endswith(".in")], key=lambda x: int(x[:-3]))
        bio = io.BytesIO()
        with zipfile.ZipFile(bio, "w", zipfile.ZIP_DEFLATED) as zf:
            for f in ins:
                for ext in (".in", ".out"):
                    fn = f[:-3] + ext
                    zf.writestr(fn, open(os.path.join(d, fn)).read())
        open(os.path.join(d, pid + ".zip"), "wb").write(bio.getvalue())
    print("zip 已重建: 2059 2066 2069 2073 2080 2094 (2088 已在 write_cases 内重建)")


if __name__ == "__main__":
    main()
