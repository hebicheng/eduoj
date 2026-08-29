#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
蓝桥杯练习系统题目整理（problems/lanqiao/<组>/<题>/ -> OJ 数据格式）

产出：
  1. problems/lanqiao_all.json        题目列表（hdu_vol11/luogu_all 同族的 OJ 格式）
  2. problems/testdata/lanqiao/<gpid>/{k.in,k.out} + <gpid>.zip
     （直接取自原始 testcase 目录，文件名规范化为 1..N）

字段映射：
  * originId      = 练习系统 gpid（去重后全局唯一），testdata 目录同名
  * statement     = description（HTML 去标签，段落 \\n\\n）
  * inputDescription / outputDescription = 同上
  * hints         = [{"title":"提示","body":...}]（后端 PATCH /api/problems/{id} 的 hints 即此结构；
                    注意 luogu_all.json 的纯字符串 hints 后端不识别）
  * tags          = ["蓝桥杯"]；source = "lanqiao"
  * timeLimitMs / memoryLimitMb = 从 hint 文本“时间限制：x s 内存限制：y MB”解析，缺省回退 time_limit/memory_limit
  * samples       = 用 1.in/1.out 生成（原 samples 字段全是占位“参考上文”）
  * difficulty    = 按题目前缀映射：基础练习→easy，算法训练/算法提高→mid，历届试题→hard

去重：组 38 与 40 有 10 题完全相同（gpid 相同）按 gpid 去重。另有 3 对跨 gpid
重复（官方两个题号、测试数据完全一致），gpid 不同视为不同题保留。

用法：
  python3 scripts/build_lanqiao_all.py            # 全量生成
  python3 scripts/build_lanqiao_all.py --dry-run  # 只转换打印，不写文件
"""
import argparse
import glob
import html as html_mod
import io
import json
import os
import re
import shutil
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC_DIR = os.path.join(ROOT, "problems", "lanqiao")
OUT_JSON = os.path.join(ROOT, "problems", "lanqiao_all.json")
TD_DIR = os.path.join(ROOT, "problems", "testdata", "lanqiao")
LANQIAO_BASE = "http://lx.lanqiao.cn"

DIFFICULTY_BY_PREFIX = [
    ("基础练习", "easy"),
    ("算法训练", "mid"),
    ("算法提高", "mid"),
    ("历届试题", "hard"),
]

# 判定 hint 是否为“数据范围/约束”类内容（进 constraints 而非 hints）
RANGE_HINT_RE = re.compile(
    r"数据范围|数据规模|的数据|%|保证|不超过|不小于|不大于|小于|大于"
    r"|[≤≤]|<=|>=|<|\\le|\\ge|~"
)

# 题面里嵌入的样例数据块标签：从这里截断到段尾（OJ 样例展示区已单独呈现样例）
SAMPLE_LABEL_RE = re.compile(
    r"样例输入|样例输出|输入样例|输出样例|输入输出样例"
    r"|Input\s*Sample|Output\s*Sample|Sample\s*Input|Sample\s*Output"
)


def cut_sample_blocks(text):
    """剔除题面里嵌入的“输入/输出样例”数据块（从首个样例标签截断到段尾）。"""
    m = SAMPLE_LABEL_RE.search(text)
    return text[:m.start()].strip() if m else text.strip()


def strip_section_shell(text):
    """去掉段首样板标签；若剩余只是“输入/输出”这类孤立标签（空壳小节），返回空。"""
    text = re.sub(r"^(输入|输出)(描述)?[:：]?\s*", "", text.strip())
    if re.fullmatch(r"[输入输出描述:：\s　]*", text):
        return ""
    return text

# ---------------------------------------------------------------- 文本转换

# 全角 → 半角（数字/字母/常见数学符号；中文标点保留）
_FW = "０１２３４５６７８９ＡＢＣＤＥＦＧＨＩＪＫＬＭＮＯＰＱＲＳＴＵＶＷＸＹＺａｂｃｄｅｆｇｈｉｊｋｌｍｎｏｐｑｒｓｔｕｖｗｘｙｚ＊＋－／＝＜＞（）：．％｜｛｝"
_HF = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz*+-/=<>():.%|{}"
_FW_TRANS = str.maketrans(_FW, _HF)


def norm_fullwidth(s):
    return s.translate(_FW_TRANS)


def conv_img(m):
    src = m.group(1) or ""
    if src.startswith("/"):
        src = LANQIAO_BASE + src
    return f"![]({src})"


def conv_table(tbl):
    """<table> 转 markdown 表格（蓝桥杯只有简单的行列展示表）。"""
    rows = []
    for tr in re.findall(r"<tr[^>]*>(.*?)</tr>", tbl, re.S | re.I):
        cells = [re.sub(r"<[^>]+>", "", c).strip() for c in re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", tr, re.S | re.I)]
        if cells:
            rows.append("| " + " | ".join(cells) + " |")
    if not rows:
        return ""
    ncols = max(r.count("|") - 1 for r in rows)
    rows = [r + " |" * (ncols + 1 - r.count("|")) if r.count("|") < ncols + 1 else r for r in rows]
    rows.insert(1, "| " + " | ".join(["---"] * ncols) + " |")
    return "\n".join(rows)


def html_to_text(raw):
    """蓝桥杯题面 HTML → 纯文本/markdown。段落用 \\n\\n，行内换行用 \\n。"""
    if not raw:
        return ""
    s = raw
    s = re.sub(r"<img[^>]*src=[\"']([^\"']*)[\"'][^>]*>", conv_img, s, flags=re.I)
    s = re.sub(r"<table[^>]*>.*?</table>", lambda m: "\n\n" + conv_table(m.group(0)) + "\n\n", s, flags=re.S | re.I)
    s = re.sub(r"<pre[^>]*>(.*?)</pre>", lambda m: "\n\n```\n" + m.group(1).strip("\n") + "\n```\n\n", s, flags=re.S | re.I)
    s = re.sub(r"<br\s*/?>", "\n", s, flags=re.I)
    s = re.sub(r"</p\s*>", "\n\n", s, flags=re.I)
    s = re.sub(r"<p[^>]*>", "", s, flags=re.I)
    s = re.sub(r"</?b(?![a-z])[^>]*>", "", s, flags=re.I)  # 源站 b 标签常劈开词/未闭合，直接去掉不加 **（负向断言避免误吃 <br>）
    s = re.sub(r"</sub>\s*<sub>", "", s, flags=re.I)  # 相邻下标 p<sub>n</sub><sub>-1</sub> 合并，避免 LaTeX 双下标
    s = re.sub(r"</sup>\s*<sup>", "", s, flags=re.I)
    s = re.sub(r"<sup[^>]*>(.*?)</sup>", r"^{\1}", s, flags=re.S | re.I)
    s = re.sub(r"<sub[^>]*>(.*?)</sub>", r"_{\1}", s, flags=re.S | re.I)
    s = re.sub(r"<[^>]+>", "", s)
    s = html_mod.unescape(s)
    s = s.replace("\u00a0", " ")
    s = norm_fullwidth(s)
    # 公式包装前保护已生成的 markdown 图片/链接与代码块，避免 URL 被当公式改写
    protected = []

    def _stash(m):
        protected.append(m.group(0))
        return f"\x00{len(protected) - 1}\x00"

    s = re.sub(r"!\[[^\]]*\]\([^)]*\)|```.+?```", _stash, s, flags=re.S)
    s = wrap_formulas(s)
    s = re.sub(r"\x00(\d+)\x00", lambda m: protected[int(m.group(1))], s)
    # 数学段以外的裸 <字母 会被 markdown 当 HTML 标签吞掉（如 <H>:<M>:<S>），转义
    _math_spans = []

    def _stash_math(mm):
        _math_spans.append(mm.group(0))
        return f"\x00m{len(_math_spans) - 1}\x00"

    s = re.sub(r"\$[^$\n]+\$", _stash_math, s)
    s = re.sub(r"(?<!\\)<(?=[a-zA-Z/])", r"\\<", s)
    s = re.sub(r"\x00m(\d+)\x00", lambda m: _math_spans[int(m.group(1))], s)
    # 字符画字段（如打印十字图用 $ 画边框，出现 3+ 连续 $）整字段转义，避免被 KaTeX 当公式
    if re.search(r"\${3,}", s):
        s = s.replace("$", "\\$")
    # 清理空白：行尾空格、tab（markdown 不用 \t）、连续空行
    s = s.replace("\t", " ")
    s = re.sub(r"\n{3,}", "\n\n", s)
    # 行首空白（半角空格/全角缩进）全部去掉——换行已由 \n\n 表达，markdown 渲染时行首空格无意义
    # （4 个空格还会被 markdown 当代码块）；代码块内部保留原样（字符画对齐依赖）
    clean = []
    in_code = False
    for ln in s.split("\n"):
        if ln.lstrip().startswith("```"):
            in_code = not in_code
            clean.append(ln.strip())
        elif in_code:
            clean.append(ln.rstrip())
        else:
            clean.append(ln.lstrip(" 　\t"))
    s = "\n".join(clean)
    s = re.sub(r"\n{3,}", "\n\n", s)
    # 换行策略：markdown 里单 \n 不换行，普通行间一律用 \n\n；
    # 表格行之间、代码块内部保留单 \n（markdown 表格/代码块语法要求）
    lines = s.split("\n")
    out = []
    in_code = False
    for i, ln in enumerate(lines):
        out.append(ln)
        if i == len(lines) - 1:
            break
        nxt = lines[i + 1]
        if ln.lstrip().startswith("```") or nxt.lstrip().startswith("```"):
            in_code = ln.lstrip().startswith("```") and not in_code
        sep = "\n" if (in_code or (ln.lstrip().startswith("|") and nxt.lstrip().startswith("|"))) else "\n\n"
        out.append(sep)
    s = "".join(out)
    s = re.sub(r"\n{3,}", "\n\n", s)
    return s.strip()


def _mathify(expr):
    """把比较符转 LaTeX 并包 $...$。"""
    e = expr.strip()
    e = e.replace("<=", " \\le ").replace(">=", " \\ge ")
    e = re.sub(r"(?<!=)<(?!=)", " < ", e)
    e = re.sub(r"(?<!=)>(?!=)", " > ", e)
    return "$" + re.sub(r"\s+", " ", e).strip() + "$"


def wrap_formulas(s):
    """按 luogu/hdu 风格把公式、变量包进 $...$。只处理可靠模式，宁缺勿滥。
    每条规则处理完即把已生成的 $...$ 段 stash 掉，避免后续规则切开已有公式。"""
    spans = []

    def _stash(m):
        spans.append(m.group(0))
        return f"\x01{len(spans) - 1}\x01"

    def _protect(text):
        return re.sub(r"\$[^$\n]+\$", _stash, text)

    def _restore(text):
        # 多轮 _protect 会产生嵌套占位符，需迭代展开
        for _ in range(32):
            if "\x01" not in text:
                break
            text = re.sub(r"\x01(\d+)\x01", lambda m: spans[int(m.group(1))], text)
        return text

    s = _protect(s)
    # 残留的空上下标（源 HTML 有未闭合 <sup>）直接丢弃
    s = re.sub(r"[\^_]\{\s*\}", "", s)
    def _balance(e):
        """去掉包裹时误吞的首 { / 尾 }（如集合记法 {a_{1},...,a_{k}}），保持括号平衡。"""
        while e.count("{") < e.count("}") and e.endswith("}"):
            e = e[:-1]
        while e.count("}") < e.count("{") and e.startswith("{"):
            e = e[1:]
        return e

    # 1) 含上下标的连续算式：1*10^{2}+2*10^{1}+3*10^{0}、A_{i}(1<=A_{i}<=T) 等，整段包 $...$
    #    字符类含比较符与逗号，避免下标+比较链/千分位被切成碎块；KaTeX 内可直接渲染 < =
    s = re.sub(
        r"[-+]?(?:[0-9A-Za-z(])[0-9A-Za-z()+\-*/^_.{}=<>≤≥≠, ]*?(?:\^\{[^{}]*\}|_\{[^{}]*\})"
        r"[0-9A-Za-z()+\-*/^_.{}=<>≤≥≠, ]*",
        lambda m: "$" + _balance(m.group(0).strip()) + "$",
        s,
    )
    s = _protect(s)
    # 2) 比较链：1<=N<=10000 / 0<=M<=100000 等
    s = re.sub(
        r"[0-9A-Za-z]+(?:\s*(?:<=|>=|<|>|=|≤|≥|≠)\s*[0-9A-Za-z]+)+",
        lambda m: _mathify(m.group(0)),
        s,
    )
    s = _protect(s)
    # 3) 紧邻中文的单字母变量：u 和 v / N 行 -> $u$ 和 $v$
    s = re.sub(
        r"(?<=[\u4e00-\u9fff（）“”，。；：、])\s?([A-Za-z])(?=\s?[\u4e00-\u9fff（）“”，。；：、\s])",
        r"$\1$",
        s,
    )
    return _restore(s)


# ---------------------------------------------------------------- 主流程


def parse_limits(hint_text, tl_default, ml_default):
    m = re.search(r"时间限制[:：]\s*([\d.]+)\s*s", hint_text)
    tl = int(float(m.group(1)) * 1000) if m else tl_default
    m = re.search(r"内存限制[:：]\s*([\d.]+)\s*MB", hint_text)
    ml = int(float(m.group(1))) if m else ml_default
    return tl, ml


def load_all():
    """读取全部原始题：返回 [{g, n, data, gpid}]，按 gpid 去重。"""
    items = []
    for pj in sorted(glob.glob(os.path.join(SRC_DIR, "*", "*", "problem.json"))):
        rel = os.path.relpath(pj, SRC_DIR)
        g, n = rel.split(os.sep)[:2]
        with open(pj, encoding="utf-8") as f:
            d = json.load(f)
        m = re.search(r"gpid=T(\d+)", d.get("source", ""))
        if not m:
            print(f"[跳过] {rel}: source 里没有 gpid", file=sys.stderr)
            continue
        items.append({"g": g, "n": n, "data": d, "gpid": int(m.group(1)),
                      "desc_len": len(d.get("description", {}).get("value", ""))})
    # 去重：gpid 相同保留 desc 更长（平手取 gpid/路径靠前）
    by_gpid = {}
    for it in sorted(items, key=lambda x: (-x["desc_len"], x["gpid"], x["g"], int(x["n"]))):
        by_gpid.setdefault(it["gpid"], it)
    return [by_gpid[k] for k in sorted(by_gpid)]


def build_item(it):
    d = it["data"]
    stmt = html_to_text(d.get("description", {}).get("value", ""))
    inp = html_to_text(d.get("input_description", {}).get("value", ""))
    outp = html_to_text(d.get("output_description", {}).get("value", ""))
    hint_raw = d.get("hint", {}).get("value", "")
    hint = html_to_text(hint_raw)
    tl, ml = parse_limits(hint_raw, d.get("time_limit", 1000), d.get("memory_limit", 512))
    prefix = d["title"].split(" ")[0]
    difficulty = next((v for p, v in DIFFICULTY_BY_PREFIX if prefix.startswith(p)), "mid")
    # hint 里的时间/内存限制与题目信息重复，删掉；只剩这些样板则整个 hint 置空
    hint = re.sub(r"^HINT[:：]\s*", "", hint)
    hint = re.sub(r"时间限制[:：]\s*[\d.]+\s*s\s*内存限制[:：]\s*[\d.]+\s*(?:MB|GB)\s*", "", hint).strip()
    # 剔除题面里嵌入的样例数据块（OJ 样例展示区已单独呈现）
    stmt = cut_sample_blocks(stmt)
    inp = cut_sample_blocks(inp)
    outp = cut_sample_blocks(outp)
    # 源数据各段自带的 "输入描述:"/"输出:" 标签与 #### 小节标题重复；只剩标签的空壳小节置空
    inp = strip_section_shell(inp)
    outp = strip_section_shell(outp)
    # hint 分类：数据范围/约束 → constraints；样例解释、算法提示等 → hints
    constraints = ""
    hints_out = []
    if hint:
        if RANGE_HINT_RE.search(hint):
            constraints = hint
        else:
            hints_out = [{"title": "提示", "body": hint}]
    # OJ 题面只有 statement 一个字段：输入/输出描述以 luogu 的 #### 小节形式并入
    parts = [stmt]
    if inp:
        parts.append("#### 输入描述\n\n" + inp)
    if outp:
        parts.append("#### 输出描述\n\n" + outp)
    return {
        "origin": "lanqiao",
        "originId": str(it["gpid"]),
        "title": d["title"],
        "type": "program",
        "difficulty": difficulty,
        "source": "lanqiao",
        "originUrl": f"{LANQIAO_BASE}/problem.page?gpid=T{it['gpid']}",
        "tags": ["蓝桥杯"],
        "timeLimitMs": tl,
        "memoryLimitMb": ml,
        "statement": "\n\n".join(parts),
        "constraints": constraints,
        "samples": [],  # build_testdata 阶段用 1.in/1.out 回填
        "hints": hints_out,
    }


def export_testdata(it, item, dry=False):
    """复制 testcase -> testdata/lanqiao/<gpid>/{k.in,k.out} 并打 <gpid>.zip；
    同时用第 1 组用例回填 samples。返回 (cases, sample)。"""
    src = os.path.join(SRC_DIR, it["g"], it["n"], "testcase")
    pairs = []
    keys = sorted({f[:-3] for f in os.listdir(src) if f.endswith(".in")}
                  & {f[:-4] for f in os.listdir(src) if f.endswith(".out")}, key=lambda x: int(x))
    for k in keys:
        with open(os.path.join(src, k + ".in"), encoding="utf-8", errors="replace") as f:
            tin = f.read()
        with open(os.path.join(src, k + ".out"), encoding="utf-8", errors="replace") as f:
            tout = f.read()
        pairs.append((tin, tout))
    gpid = it["gpid"]
    sample = None
    if pairs:
        def _norm(t):
            return t.replace("\r\n", "\n").rstrip("\n")
        sample = {"input": _norm(pairs[0][0]), "output": _norm(pairs[0][1])}
    if dry:
        return pairs, sample
    dst = os.path.join(TD_DIR, str(gpid))
    if os.path.isdir(dst):
        shutil.rmtree(dst)
    os.makedirs(dst)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for i, (tin, tout) in enumerate(pairs, start=1):
            for ext, text in ((".in", tin), (".out", tout)):
                with open(os.path.join(dst, f"{i}{ext}"), "w", encoding="utf-8", newline="") as f:
                    f.write(text)
                zf.writestr(f"{i}{ext}", text)
    with open(os.path.join(dst, f"{gpid}.zip"), "wb") as f:
        f.write(buf.getvalue())
    return pairs, sample


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    its = load_all()
    print(f"原始 {sum(1 for _ in glob.glob(os.path.join(SRC_DIR, '*', '*', 'problem.json')))} 题，"
          f"去重后 {len(its)} 题（gpid 唯一）")
    out = []
    for it in its:
        item = build_item(it)
        pairs, sample = export_testdata(it, item, dry=args.dry_run)
        item["samples"] = [sample] if sample else []
        out.append(item)
        empty_in = [i + 1 for i, (a, _) in enumerate(pairs) if not a.strip()]
        empty_out = [i + 1 for i, (_, b) in enumerate(pairs) if not b.strip()]
        flag = ""
        if empty_in:
            flag += f" 空in:{empty_in}"
        if empty_out:
            flag += f" 空out:{empty_out}"
        print(f"  T{it['gpid']:<4} [{it['g']}/{it['n']}] {item['title'][:24]:<26} "
              f"cases={len(pairs)} tl={item['timeLimitMs']} ml={item['memoryLimitMb']}{flag}")
    if not args.dry_run:
        with open(OUT_JSON, "w", encoding="utf-8") as f:
            json.dump(out, f, ensure_ascii=False, indent=1)
        print(f"\n已写 {OUT_JSON}（{len(out)} 题）；testdata -> {os.path.relpath(TD_DIR, ROOT)}")


if __name__ == "__main__":
    main()
