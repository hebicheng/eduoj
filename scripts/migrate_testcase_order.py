#!/usr/bin/env python3
"""历史 testcase 顺序迁移：把"字典序重编号"的上传结果修正为自然序。

背景：修复前的 TestcaseService.extractInOutPairs 用 TreeMap 字典序收集 .in，
再重命名为 1..N，导致原 zip 为 1.in~N.in（N>=10）时 case 号与原始文件名错位
（如 27.in 排在第 20 位）。后端已修复为自然序；本脚本把存量数据按置换反推重排。

原理：原名恰为 {1..N} 时，旧上传顺序 L = sorted(["1".."N"])（字典序），
旧 case pos 的内容 = 原名 L[pos-1]。目标：原名 j 的内容成为 case j。
即 new case j <- old case pos(j)，pos(j) = L.index(str(j)) + 1。

对每条 case_count >= 10 的记录：
  1. 校验 DB mate_json 与磁盘文件自洽（1..N 的 .in/.out），不自洽则跳过；
  2. 磁盘文件按置换两段式重命名（先全部挪到临时名，避免互相覆盖）；
  3. 重建 mate_json：每个 index 的 score/hidden 等字段原样保留（分值留在 index 上，
     与用户决策一致），只把 inputFile/outputFile 指向重命名后的文件；
  4. UPDATE mate_json 并置 synced_at = NULL —— 下次该题有人提交时
     JudgeWorker.ensureSynced 会自动把新文件+新 mate.json 推到判题机。

用法（默认 dry-run，只打印计划不落盘；确认后加 --apply）：
  python3 migrate_testcase_order.py --dsn "postgresql://eduoj:<pwd>@127.0.0.1:5432/eduoj" \
      --data-dir /home/eduoj/.eduoj/testcase [--apply] [--ids TC-xxx,TC-yyy]

依赖：psql 在 PATH 中；脚本需能读写 --data-dir（root 运行会自动把改动文件
chown 回原目录属主，保持后端服务账号可读写）。
"""

import argparse
import json
import os
import shutil
import subprocess
import sys

TMP_SUFFIX = ".migrating"


def psql(dsn: str, sql: str) -> str:
    # -F \t：默认分隔符是 |，会和 mate_json 内容拼在一起无法切分
    r = subprocess.run(["psql", dsn, "-tA", "-F", "\t", "-c", sql],
                       capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit(f"psql failed: {r.stderr.strip()}")
    return r.stdout


def lex_positions(n: int) -> dict:
    """original j (1-based) -> old case position pos(j)，基于字典序排列 1..N。"""
    lex = sorted((str(i) for i in range(1, n + 1)))
    return {j: lex.index(str(j)) + 1 for j in range(1, n + 1)}


def chown_to_dir_owner(path: str, dir_stat: os.stat_result) -> None:
    if os.geteuid() == 0:
        os.chown(path, dir_stat.st_uid, dir_stat.st_gid)


def migrate_one(tc_id: str, n: int, mate: dict, data_dir: str, apply: bool) -> str:
    tc_dir = os.path.join(data_dir, tc_id)
    if not os.path.isdir(tc_dir):
        return "SKIP(no disk dir)"

    tcs = mate.get("testcases")
    if not isinstance(tcs, list) or len(tcs) != n:
        return f"SKIP(mate testcases={len(tcs) if isinstance(tcs, list) else '?'} != case_count={n})"
    if mate.get("order") == "natural":
        # 已是自然序：包括修复后新上传的包（buildMate 会写此标记）和已迁移过的包
        return "SKIP(already natural)"

    # 校验 DB 侧：index 1..N 连续，文件名 i.in/i.out
    by_index = {}
    for e in tcs:
        if not isinstance(e, dict) or e.get("index") not in range(1, n + 1):
            return "SKIP(mate index not 1..N)"
        if e["index"] in by_index:
            return "SKIP(duplicate index)"
        by_index[e["index"]] = e
    for i in range(1, n + 1):
        e = by_index[i]
        if e.get("inputFile") != f"{i}.in" or e.get("outputFile") != f"{i}.out":
            return f"SKIP(mate files not {i}.in/{i}.out pattern)"

    # 校验磁盘侧：恰有 1..N 的 .in/.out（忽略 mate.json 等杂项）
    disk = set(os.listdir(tc_dir))
    expect = {f"{i}.{ext}" for i in range(1, n + 1) for ext in ("in", "out")}
    if not expect.issubset(disk):
        return f"SKIP(missing disk files: {sorted(expect - disk)[:4]}...)"

    pos = lex_positions(n)
    if all(pos[j] == j for j in range(1, n + 1)):
        return "SKIP(already natural order)"

    dir_stat = os.stat(tc_dir)
    if apply:
        # 两段式重命名：先把所有旧文件挪到临时名，再落到目标名，避免互相覆盖
        for j in range(1, n + 1):
            for ext in ("in", "out"):
                src = os.path.join(tc_dir, f"{pos[j]}.{ext}")
                dst = os.path.join(tc_dir, f"{j}.{ext}{TMP_SUFFIX}")
                shutil.move(src, dst)
        for j in range(1, n + 1):
            for ext in ("in", "out"):
                p = os.path.join(tc_dir, f"{j}.{ext}{TMP_SUFFIX}")
                final = p[: -len(TMP_SUFFIX)]
                shutil.move(p, final)
                chown_to_dir_owner(final, dir_stat)

        # 重建 mate_json：字段留在 index 上（score/hidden 等原样），只改文件指向；
        # 写入自然序标记防止重复执行二次置换
        new_tcs = []
        for j in range(1, n + 1):
            e = dict(by_index[j])
            e["index"] = j
            e["inputFile"] = f"{j}.in"
            e["outputFile"] = f"{j}.out"
            new_tcs.append(e)
        mate["order"] = "natural"
        mate["testcases"] = new_tcs
        payload = json.dumps(mate, ensure_ascii=False).replace("'", "''")
        psql(dsn_global, f"UPDATE problem_testcase SET mate_json = '{payload}'::jsonb, "
                         f"synced_at = NULL WHERE id = '{tc_id}'")
    sample = ", ".join(f"{j}<-{pos[j]}" for j in range(1, min(4, n) + 1))
    return f"{'MIGRATED' if apply else 'PLAN'}  N={n}  {sample}..."


def main() -> None:
    global dsn_global
    ap = argparse.ArgumentParser(description="历史 testcase 字典序→自然序迁移")
    ap.add_argument("--dsn", default=os.environ.get("EDUOJ_DB_URL", ""),
                    help="libpq 连接串，如 postgresql://eduoj:pwd@127.0.0.1:5432/eduoj")
    ap.add_argument("--data-dir", default="/home/eduoj/.eduoj/testcase",
                    help="后端测试数据磁盘目录（user.home/.eduoj/testcase）")
    ap.add_argument("--ids", default="", help="只处理这些 tcId（逗号分隔）；默认全部 case_count>=10")
    ap.add_argument("--apply", action="store_true", help="真正执行；缺省为 dry-run")
    args = ap.parse_args()
    if not args.dsn:
        sys.exit("请用 --dsn 或环境变量 EDUOJ_DB_URL 提供 psql 连接串")
    dsn_global = args.dsn

    where = "WHERE case_count >= 10"
    if args.ids:
        ids = [i.strip() for i in args.ids.split(",") if i.strip()]
        where += " AND id IN (%s)" % ",".join(f"'{i}'" for i in ids)
    rows = psql(args.dsn,
                f"SELECT id, case_count, mate_json::text FROM problem_testcase {where} ORDER BY id")

    migrated = skipped = 0
    for line in rows.splitlines():
        if not line.strip():
            continue
        try:
            tc_id, case_count, mate_text = line.split("\t", 2)
        except ValueError:
            print(f"BAD ROW: {line[:80]}")
            skipped += 1
            continue
        result = migrate_one(tc_id, int(case_count), json.loads(mate_text),
                             args.data_dir, args.apply)
        print(f"{tc_id}: {result}")
        if result.startswith(("MIGRATED", "PLAN")):
            migrated += 1
        else:
            skipped += 1

    mode = "APPLIED" if args.apply else "DRY-RUN"
    print(f"\n{mode}: {migrated} to migrate, {skipped} skipped."
          + ("" if args.apply else "\n确认无误后加 --apply 执行；执行后各题下次提交时自动同步判题机。"))


if __name__ == "__main__":
    main()
