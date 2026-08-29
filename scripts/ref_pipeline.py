#!/usr/bin/env python3
# 用洛谷 accepted 标程(绝对正确)为全部 213 题重建测试数据 zip。
# 思路: 抓标程 -> 用标程跑所有已有 .in(官方样例+现有zip+旧gen/edge) -> 产出正确 .out -> 重建 zip。
# 不分析旧 AI 标程错在哪, 直接被标程取代。只记录"标程跑挂的输入"(那才是测试输入本身的问题)。
import os, sys, json, urllib.request, urllib.parse, re, subprocess, zipfile, glob, time, random, importlib, resource, signal, collections

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
COOKIE = open(os.path.expanduser("~/.luogu_cookie")).read().strip()
REFDIR = os.path.join(ROOT, "problems", "_refs")
TDDIR = os.path.join(ROOT, "problems", "testdata", "luogu")
LOGPATH = os.path.join(ROOT, "_ref_log.txt")
MEM_LIMIT = 1_500_000_000  # 1.5GB

os.makedirs(REFDIR, exist_ok=True)
logf = open(LOGPATH, "a", buffering=1)

done_pids = set()
if os.path.exists(LOGPATH):
    for line in open(LOGPATH):
        if line.startswith("OK ") or line.startswith("PARTIAL "):
            done_pids.add(line.split()[1])

def log(s):
    print(s, flush=True)
    logf.write(s + "\n")

def fetch(url, pid):
    # 走 curl 子进程(比 urllib 在此环境更稳, 不易卡死)
    for attempt in range(4):
        try:
            p = subprocess.run(
                ["curl", "-sL", "--max-time", "25", url,
                 "-H", "User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
                 "-H", "Referer: https://www.luogu.com.cn/problem/P%s" % pid,
                 "-H", "Cookie: %s" % COOKIE,
                 "-H", "Accept: application/json, text/plain, */*",
                 "-H", "X-Requested-With: XMLHttpRequest"],
                capture_output=True, text=True, timeout=35)
            data = p.stdout
            if "auth/login" in data[:300] or data.strip().startswith("<!DOCTYPE"):
                time.sleep(1.2); continue
            if not data.strip():
                time.sleep(1.2); continue
            return data
        except Exception as e:
            time.sleep(1.2)
    return ""

def parse_json(raw):
    raw = raw.strip()
    if raw.startswith("{"):
        return json.loads(raw)
    m = re.search(r"decodeURIComponent\((['\"])(.*?)\1\)", raw, re.S)
    if m:
        try:
            return json.loads(urllib.parse.unquote(m.group(2)))
        except Exception:
            return None
    return None

def detect_lang(src):
    if "#include" in src or "using namespace" in src or ("int main" in src and ("cin" in src or "cout" in src or "scanf" in src or "printf" in src)):
        return "cpp"
    if re.search(r"\bdef \w+\(", src) or ("print(" in src and "include" not in src):
        return "py"
    if "public class" in src or "public static void main" in src:
        return "java"
    return "unknown"

def get_ref(pid):
    meta_path = os.path.join(REFDIR, "P%s.meta.json" % pid)
    if os.path.exists(meta_path):
        m = json.load(open(meta_path))
        if os.path.exists(m["path"]):
            return m["path"], m["lang"], m.get("rid")
    list_url = "https://www.luogu.com.cn/record/list?pid=P%s&status=12&page=1&_contentOnly=1" % pid
    raw = fetch(list_url, pid)
    js = parse_json(raw)
    if not js:
        return None, None, None
    try:
        recs = js["currentData"]["records"]["result"]
    except Exception:
        return None, None, None
    for rec in recs[:20]:
        rid = rec["id"]
        durl = "https://www.luogu.com.cn/record/%s?_contentOnly=1" % rid
        draw = fetch(durl, pid)
        djs = parse_json(draw)
        if not djs:
            continue
        try:
            src = djs["currentData"]["record"]["sourceCode"]
        except Exception:
            continue
        if not src or not src.strip():
            continue
        lang = detect_lang(src)
        if lang in ("cpp", "py"):
            ext = "cpp" if lang == "cpp" else "py"
            sp = os.path.join(REFDIR, "P%s.src.%s" % (pid, ext))
            open(sp, "w").write(src)
            json.dump({"path": sp, "lang": lang, "rid": rid}, open(meta_path, "w"))
            return sp, lang, rid
        time.sleep(0.15)
    return None, None, None

def _limit():
    try:
        resource.setrlimit(resource.RLIMIT_AS, (MEM_LIMIT, MEM_LIMIT))
    except Exception:
        pass

def run_src(sp, lang, inp, timeout=45):
    try:
        if lang == "cpp":
            binp = os.path.join(REFDIR, "P%s.bin" % os.path.basename(sp)[1:].split(".")[0])
            inc = os.path.join(REFDIR, "stdc_h")
            if not os.path.exists(binp):
                r = subprocess.run(["g++", "-O2", "-std=c++17", "-I", inc, "-o", binp, sp],
                                   capture_output=True, text=True, timeout=90)
                if r.returncode != 0:
                    r = subprocess.run(["g++", "-std=c++14", "-I", inc, "-o", binp, sp],
                                       capture_output=True, text=True, timeout=90)
                    if r.returncode != 0:
                        return None, "COMPILE_FAIL"
            cmd = [binp]
        else:
            cmd = [sys.executable, sp]
        p = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                             stderr=subprocess.PIPE, start_new_session=True, preexec_fn=_limit)
        try:
            out, err = p.communicate(inp.encode("utf-8", "replace"), timeout=timeout)
        except subprocess.TimeoutExpired:
            try:
                os.killpg(os.getpgid(p.pid), signal.SIGKILL)
            except Exception:
                pass
            return None, "TLE"
        if p.returncode != 0:
            return None, "RTE"
        return out.decode("utf-8", "replace"), "OK"
    except Exception as e:
        return None, "ERR:%s" % str(e)[:40]

def _all_json_for_pid(pid):
    """从 luogu_all.json 取单题 item（单题 luogu_P*.json 已弃用）。"""
    p = os.path.join(ROOT, "problems", "luogu_all.json")
    if not os.path.exists(p):
        return None
    try:
        for it in json.load(open(p, encoding="utf-8")):
            oid = str(it.get("originId", ""))
            m = re.search(r"(\d+)", oid)
            if m and m.group(1) == str(pid):
                return it
    except Exception:
        pass
    return None

def gather_inputs(pid):
    inputs = collections.OrderedDict()
    item = _all_json_for_pid(pid)
    if item is None:
        jp = os.path.join(ROOT, "problems", "luogu_P%s.json" % pid)
        if os.path.exists(jp):
            item = json.load(open(jp))
            if isinstance(item, list):
                item = item[0]
    if item:
        for s in item.get("samples", []):
            if isinstance(s, dict) and s.get("input"):
                inputs.setdefault(s["input"], "sample")
    zp = os.path.join(TDDIR, pid, "%s.zip" % pid)
    if os.path.exists(zp):
        try:
            z = zipfile.ZipFile(zp)
            ins = sorted([n for n in z.namelist() if n.endswith(".in")],
                         key=lambda x: int(re.sub(r"\D", "", x) or 0))
            for n in ins:
                inputs.setdefault(z.read(n).decode("utf-8", "replace"), "existing")
        except Exception:
            pass
    sp = os.path.join(ROOT, "problems", "solutions", "luogu", "P%s.py" % pid)
    if os.path.exists(sp):
        try:
            mod = importlib.import_module("problems.solutions.luogu.P%s" % pid)
            if hasattr(mod, "gen"):
                rng = random.Random(20260825)
                for _ in range(20):
                    try:
                        g = mod.gen(rng)
                        if g and g.strip():
                            inputs.setdefault(g, "gen")
                    except Exception:
                        pass
            for e in getattr(mod, "EDGE_CASES", []):
                if e and e.strip():
                    inputs.setdefault(e, "edge")
        except Exception:
            pass
    return inputs

def regen(pid):
    sp, lang, rid = get_ref(pid)
    if not sp:
        log("NO_REF %s" % pid)
        return
    inputs = gather_inputs(pid)
    if not inputs:
        log("NO_INPUT %s" % pid)
        return
    cases = []
    failed = []
    for inp, src in inputs.items():
        out, st = run_src(sp, lang, inp)
        if st == "OK" and out is not None:
            cases.append((inp, out))
        else:
            failed.append((src, st, inp[:50]))
    if not cases:
        log("ALL_FAIL %s (ref=%s lang=%s rid=%s)" % (pid, os.path.basename(sp), lang, rid))
        return
    out_dir = os.path.join(TDDIR, pid)
    os.makedirs(out_dir, exist_ok=True)
    zp = os.path.join(out_dir, "%s.zip" % pid)
    with zipfile.ZipFile(zp, "w") as z:
        for i, (inp, out) in enumerate(cases, 1):
            z.writestr("%d.in" % i, inp)
            z.writestr("%d.out" % i, out)
    # 失败输入记录(输入本身的问题, 非标程问题)
    for src, st, head in failed:
        log("  BAD_INPUT %s src=%s st=%s head=%r" % (pid, src, st, head))
    status = "OK" if not failed else "PARTIAL"
    log("%s %s cases=%d bad=%d ref=%s lang=%s rid=%s" % (
        status, pid, len(cases), len(failed), os.path.basename(sp), lang, rid))

def main():
    pids = sorted(set(
        os.path.basename(p)[len("luogu_P"):-len(".json")]
        for p in glob.glob(os.path.join(ROOT, "problems", "luogu_P*.json"))
        if os.path.basename(p)[len("luogu_P"):-len(".json")].isdigit()
    ), key=int)
    only = sys.argv[1:] if len(sys.argv) > 1 else None
    if only:
        pids = [p for p in pids if p in only]
    todo = [p for p in pids if p not in done_pids]
    log("=== start, total=%d todo=%d ===" % (len(pids), len(todo)))
    for pid in todo:
        try:
            regen(pid)
        except Exception as e:
            log("EXCEPTION %s %s" % (pid, repr(e)[:120]))
        time.sleep(0.1)
    log("=== done ===")

if __name__ == "__main__":
    main()
