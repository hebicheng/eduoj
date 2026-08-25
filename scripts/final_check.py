#!/usr/bin/env python3
# -*- coding: utf-8 -*-
import json
import re

d = json.load(open("problems/hdu_vol11_updated.json", encoding="utf-8"))
bad = []
for p in d:
    s = p["statement"]
    oid = p["originId"]
    if "输入：" not in s or "输出：" not in s:
        bad.append((oid, "missing IO"))
    if not s.strip():
        bad.append((oid, "empty"))
    # stray raw '<' or '>' not inside a math span
    for m in re.finditer(r"[^\\$]<[^\\$]", s):
        bad.append((oid, "stray <", s[max(0, m.start() - 10):m.start() + 10]))
        break

print("STRUCTURAL ISSUES:", bad[:20])
print("total problems:", len(d))

spot = ("2005", "2062", "2088", "2090", "2095", "2098", "2099", "2053", "2058")
for p in d:
    if p["originId"] in spot:
        print("====", p["originId"], p["title"])
        print(p["statement"])
        print()
