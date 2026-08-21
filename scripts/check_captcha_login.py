#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
验证 EduOJ 登录的滑动验证码能否拦住「脚本自动化登录」。

三个场景：
  1) 不带 captchaVerification 直接登录        -> 预期被拦（400 请先完成滑动验证）
  2) 伪造 captchaVerification 登录            -> 预期被拦（400 滑动验证失败或已过期）
  3) 自动走完整滑块链路（拉拼图->找缺口->提交轨迹->登录）
     -> 展示自动化破解尝试能否被拦（重点观察 /captcha/check 是否放行）

用法：
  python scripts/check_captcha_login.py --user <账号> --pass <密码> [--base http://localhost:8081]

依赖：
  pip install requests pillow
"""
from __future__ import annotations

import argparse
import base64
import io
import json
import sys
import time
import uuid

try:
    import requests
except ImportError:  # pragma: no cover
    sys.exit("缺少依赖：请先 pip install requests")
try:
    from PIL import Image
except ImportError:  # pragma: no cover
    Image = None  # 场景 3 需要 Pillow 做缺口识别，缺省时跳过场景 3

# 兼容新旧部署：当前代码是 /api/captcha/**；若后端还是旧进程（/captcha/**），自动回退
CAPTCHA_GET_PATHS = ("/api/captcha/get", "/captcha/get")
CAPTCHA_CHECK_PATHS = ("/api/captcha/check", "/captcha/check")
LOGIN_PATH = "/api/auth/login"


def brief(resp: requests.Response) -> str:
    """把响应压缩成一行可读摘要（截断 body）。"""
    try:
        body = resp.json()
    except Exception:
        body = resp.text[:200]
    text = json.dumps(body, ensure_ascii=False)
    return f"HTTP {resp.status_code}  {text[:300]}"


def post_first(session, base: str, paths, **kw) -> tuple[requests.Response | None, str]:
    """按顺序尝试多个候选路径，404 时自动换下一个，返回 (响应, 实际路径)。"""
    last = None
    for p in paths:
        try:
            r = session.post(base + p, timeout=20, **kw)
            last = r
            if r.status_code != 404:
                return r, p
        except requests.RequestException as e:
            last = e
    return last, paths[-1]


# ---------- 场景 1 / 2：不带或伪造验证码直接登录 ----------
def login(session, base: str, username: str, password: str,
          captcha_verification: str | None) -> requests.Response:
    body = {"username": username, "password": password}
    if captcha_verification is not None:
        body["captchaVerification"] = captcha_verification
    r, _ = post_first(session, base, (LOGIN_PATH,), json=body)
    assert r is not None
    return r


# ---------- 场景 3：自动滑块 ----------
def get_captcha(session, base: str, client_uid: str):
    r, path = post_first(
        session, base, CAPTCHA_GET_PATHS,
        json={"captchaType": "blockPuzzle", "clientUid": client_uid, "ts": int(time.time() * 1000)},
    )
    if r is None or r.status_code >= 400:
        return None, None, None, f"拉取拼图失败: {brief(r) if r else r}"
    data = r.json()
    if data.get("repCode") != "0000" or not data.get("repData"):
        return None, None, None, f"拉取拼图被拒: {brief(r)}"
    rd = data["repData"]
    return rd["originalImageBase64"], rd["jigsawImageBase64"], rd["token"], None


def find_gap_x(original_b64: str, jigsaw_b64: str) -> int:
    """
    在 original 图上用模板匹配找缺口 x：
    captcha-plus 的底图在缺口处会用「白色遮罩 + 暗色描边」抹掉拼图块，
    把 jigsaw 的镂空 mask 在原图上滑动，得分最高的 x 即缺口左缘。
    """
    orig = Image.open(io.BytesIO(base64.b64decode(original_b64))).convert("RGBA")
    jig = Image.open(io.BytesIO(base64.b64decode(jigsaw_b64))).convert("RGBA")
    jw, jh = jig.size
    ow, oh = orig.size
    opx = orig.load()
    jpx = jig.load()

    # 预提取 jigsaw 非透明 mask 点集
    pts = [(x, y) for y in range(jh) for x in range(jw) if jpx[x, y][3] > 20]
    if not pts:
        return 0

    best_x, best_score = 0, -1.0
    max_x = ow - jw
    for x in range(max_x + 1):
        white = dark = total = 0
        for mx, my in pts:
            px, py = x + mx, my
            if px >= ow:
                continue
            r, g, b, _ = opx[px, py]
            total += 1
            if r > 200 and g > 200 and b > 200:
                white += 1.6
            elif r < 80 and g < 80 and b < 80:
                dark += 1.0
        score = (white + dark) / total if total else 0
        if score > best_score:
            best_score, best_x = score, x
    return best_x


def check_captcha(session, base: str, client_uid: str, token: str, x: int) -> str | None:
    point_json = json.dumps({"x": float(x), "y": 5.0})  # aes-status=false，明文提交
    payload = {
        "captchaType": "blockPuzzle",
        "pointJson": point_json,
        "token": token,
        "clientUid": client_uid,
        "ts": int(time.time() * 1000),
    }
    r, _ = post_first(session, base, CAPTCHA_CHECK_PATHS, json=payload)
    if r is None or r.status_code >= 400:
        return None
    data = r.json()
    if data.get("repCode") != "0000" or not data.get("repData"):
        return None
    return data["repData"].get("captchaVerification")


def main():
    ap = argparse.ArgumentParser(description="验证 EduOJ 滑动验证码对脚本登录的拦截")
    ap.add_argument("--base", default="http://localhost:8081", help="后端地址（默认本地 8081）")
    ap.add_argument("--user", required=True, help="测试账号（登录不一定成功，被拦也符合预期）")
    ap.add_argument("--pass", dest="password", required=True, help="测试账号密码")
    args = ap.parse_args()

    session = requests.Session()
    session.headers.update({"User-Agent": "python-captcha-probe/1.0"})

    print(f"目标: {args.base}\n")

    # ---- 场景 1 ----
    print("【场景 1】不带验证码直接登录（纯脚本请求）")
    r = login(session, args.base, args.user, args.password, captcha_verification=None)
    print(f"  响应: {brief(r)}")
    blocked = r.status_code >= 400 or "token" not in (r.json() or {}).get("data", {})
    print(f"  => 结果: {'被拦截 ✅（脚本不带验证码无法登录）' if blocked else '⚠️ 竟然放行了，风险！'}\n")

    # ---- 场景 2 ----
    print("【场景 2】伪造 captchaVerification 登录")
    fake = f"fake-token---{json.dumps({'x': 5.0, 'y': 5.0})}"
    r = login(session, args.base, args.user, args.password, captcha_verification=fake)
    print(f"  响应: {brief(r)}")
    blocked = r.status_code >= 400 or "token" not in (r.json() or {}).get("data", {})
    print(f"  => 结果: {'被拦截 ✅（伪造验证码无效）' if blocked else '⚠️ 竟然放行了，风险！'}\n")

    # ---- 场景 3 ----
    print("【场景 3】自动走完整滑块链路（拉拼图→图像找缺口→提交轨迹→登录）")
    if Image is None:
        print("  跳过：未安装 Pillow（pip install pillow 后可启用此场景）\n")
        return
    client_uid = uuid.uuid4().hex
    orig_b64, jig_b64, token, err = get_captcha(session, args.base, client_uid)
    if err:
        print(f"  {err}\n")
        return
    print("  已拉到拼图，正在图像分析找缺口...")
    t0 = time.time()
    gap_x = find_gap_x(orig_b64, jig_b64)
    print(f"  识别到缺口 x={gap_x}（耗时 {time.time()-t0:.1f}s），提交轨迹校验...")
    cv = check_captcha(session, args.base, client_uid, token, gap_x)
    if cv is None:
        print("  轨迹校验被拒 ✅（/captcha/check 未放行，自动化提交无效）\n")
        return
    print("  ⚠️ /captcha/check 竟然通过了，继续尝试用它登录...")
    r = login(session, args.base, args.user, args.password, captcha_verification=cv)
    print(f"  登录响应: {brief(r)}")
    ok = r.status_code < 400 and "token" in (r.json() or {}).get("data", {})
    print(f"  => 结果: {'⚠️ 自动滑块+登录链路被脚本打通，需要加强风控！' if ok else '✅ 虽然拿到了验证码但登录仍被拦/凭据错误'}\n")

    print("结论：若场景 1/2 均被拦，说明纯脚本/伪造验证码无法直接登录，滑动验证码生效。")


if __name__ == "__main__":
    main()
