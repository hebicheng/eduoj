#!/usr/bin/env python3
# -*- coding: utf-8 -*-
import json
import re

d = json.load(open("problems/hdu_vol11_updated.json", encoding="utf-8"))
issues = []
for p in d:
    s = p["statement"]
    oid = p["originId"]
    for bad in ["\\LE", "\\GE", "\\NE", "\\X", "≤", "≥", "×", "－", "＞", "＜",
                "＝", "（", "）", "ｎ", "ｍ"]:
        if bad in s:
            issues.append((oid, "leftover " + bad, s[:60]))
    # count only unescaped $ (not preceded by backslash)
    unescaped = re.findall(r"(?<!\\)\$", s)
    if len(unescaped) % 2 != 0:
        issues.append((oid, "odd $ count", s[:80]))
    # emoticon like ^-^ / ^0^ accidentally wrapped
    if re.search(r"\^\W\^", s):
        issues.append((oid, "emoticon-like", s[:60]))

print("TOTAL ISSUES:", len(issues))
for i in issues[:80]:
    print(i[0], i[1], "|", i[2])
