# Run after VITE_API_MOCK=false npm run build. Use OJ_BROWSER=chromium or webkit.
import os
import unittest
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
dist = root / "dist"
problem = {
    "id": 1001,
    "publicCode": "P1001",
    "title": "两数之和与区间查询",
    "tags": ["数组", "前缀和"],
    "difficulty": "easy",
    "submissions": 342,
    "acceptance": 63,
    "type": "program",
    "status": "published",
    "statement": "给定两个整数 **A** 和 **B**，请计算它们的和。",
    "inputDescription": "一行两个整数。",
    "outputDescription": "输出一个整数。",
    "samples": [{"input": "1 2", "output": "3"}],
    "allowedLanguages": ["cpp17", "python3"],
    "timeLimitMs": 1000,
    "memoryLimitMb": 256,
    "practiceMode": "acm",
    "kind": "asset",
    "assetScope": "public",
}
user = {
    "id": "11",
    "username": "reviewer",
    "realName": "测试管理员",
    "nickname": "测试管理员",
    "role": "super",
    "roles": ["super"],
    "status": "active",
    "createdAt": "2026-06-01T08:00:00Z",
    "email": "preview@example.invalid",
    "className": "示例一班",
    "department": "计算机学院",
}
progress = {
    "percent": 0,
    "solved": 0,
    "total": 8,
    "byDifficulty": {
        k: {"solved": 0, "total": 8 if k == "easy" else 0}
        for k in ["easy", "mid", "hard"]
    },
    "streak": {"days": 0, "cells": [0] * 7},
    "byKnowledge": [],
}
solve = {
    "problem": problem,
    "context": None,
    "policy": {"canSubmit": False, "usedSubmissions": 0, "rejectReason": "请先登录"},
    "myState": {"practiceStatus": "none", "contextStatus": "none"},
    "myDraft": None,
    "navigation": {},
    "discussionPolicy": {"canDiscuss": True},
    "solutionPolicy": {"canView": True},
}
rows = [
    dict(problem, id=1001 + i, publicCode=f"P{1001 + i}", title=t)
    for i, t in enumerate(
        [
            problem["title"],
            "图上的最短路径与多源动态规划：非常长的题目名称示例",
            "最小生成树",
            "快速排序",
            "合并两个有序链表",
            "树的直径",
            "简单模拟",
            "反转字符串",
        ]
    )
]
api = {
    "/api/problems": rows,
    "/api/problems/my-progress": progress,
    "/api/problems/1001/solve": solve,
    "/api/auth/me": user,
    "/api/users": {"items": [user], "total": 1, "roleCounts": {"super": 1}},
    "/api/languages": [],
    "/api/notifications/unread-count": {"count": 0},
}
for k in ["activities", "courses", "contests", "notifications", "practices", "practice-collections"]:
    api["/api/" + k] = {"items": [], "total": 0, "counts": {}, "unreadCount": 0}
api["/api/users"]["roleCounts"]["all"] = 1
api["/api/submissions/summary"] = {
    "total": 1,
    "accepted": 1,
    "acceptanceRate": 100,
    "today": 1,
}
api["/api/submissions"] = [
    {
        "id": "S123",
        "userId": "11",
        "username": "reviewer",
        "problemId": 1001,
        "problemTitle": problem["title"],
        "judgeStatus": "finished",
        "verdict": "AC",
        "score": 100,
        "language": "cpp17",
        "timeMs": 18,
        "memoryKb": 1024,
        "submittedAt": "2026-12-30T05:31:00Z",
        "contextType": "public",
    }
]
api["/api/problems/1001/solution"] = None


def route(r):
    u = urlparse(r.request.url)
    path = u.path
    if u.hostname != "oj.test":
        return r.abort()
    if path.startswith("/api/"):
        calls.append((r.request.method, path))
        if path in bad:
            return r.fulfill(
                status=503, json={"error": {"code": "TEMP", "message": "服务暂不可用"}}
            )
        data = api.get(path, {} if "site" in path else [])
        return r.fulfill(
            json={
                "data": data,
                "page": {
                    "pageNo": 1,
                    "pageSize": 20,
                    "total": len(data) if isinstance(data, list) else 0,
                },
            }
        )
    asset = (dist / path.lstrip("/")).resolve()
    if not asset.is_relative_to(dist):
        return r.abort()
    return r.fulfill(path=asset if asset.is_file() else dist / "index.html")


class Reliability(unittest.TestCase):
    def setUp(self):
        global bad, calls
        bad, calls = set(), []
        pw = sync_playwright().start()
        self.addCleanup(pw.stop)
        engine = {"chromium": pw.chromium, "webkit": pw.webkit}[
            os.getenv("OJ_BROWSER", "chromium")
        ]
        browser = engine.launch()
        self.addCleanup(browser.close)
        self.p = browser.new_page(service_workers="block")
        self.p.set_default_timeout(4000)
        self.errors = []
        self.scripts = []
        self.p.on(
            "request",
            lambda r: (
                self.scripts.append(urlparse(r.url))
                if r.resource_type == "script"
                else None
            ),
        )
        self.p.on("pageerror", lambda e: self.errors.append(str(e)))
        self.p.route("**/*", route)

    def visit(self, path, login=True):
        if login:
            self.p.add_init_script("localStorage.setItem('eduoj_token','test-only')")
        self.p.goto("https://oj.test" + path, wait_until="networkidle", timeout=15000)

    def tearDown(self):
        self.assertFalse(self.errors)
        self.assertTrue(all(url.hostname == "oj.test" for url in self.scripts))

    def screenshot(self, name):
        if folder := os.getenv("OJ_SCREENSHOTS"):
            self.p.screenshot(path=Path(folder) / (name + ".png"), animations="disabled")

    def test_default_site_brand(self):
        p = self.p
        site = {"siteName": "SICNU OJ", "logoUrl": "", "faviconUrl": "", "openRegister": True}
        p.route("**/api/system/public", lambda r: r.fulfill(json={"data": site}))
        for path in ["/problems", "/problems/1001", "/login", "/register", "/forgot-password"]:
            with self.subTest(path=path):
                self.visit(path, login=False)
                home = p.get_by_role("link", name="SICNU OJ", exact=True)
                home.locator(".site-wordmark").wait_for()
                mark = home.locator(".site-mark")
                self.assertTrue(mark.evaluate("img => img.naturalWidth > 0"))
                self.assertEqual(mark.get_attribute("src"), p.locator('link[rel=icon]').get_attribute("href"))
                self.assertEqual(mark.bounding_box()["width"], 30)
                self.assertEqual(home.get_attribute("href"), "/")
        site["maintenance"] = True
        self.visit("/login", login=False)
        mark = p.locator(".maintenance-card .site-mark")
        self.assertEqual(mark.bounding_box()["width"], 52)
        self.assertEqual(mark.get_attribute("src"), p.locator('link[rel=icon]').get_attribute("href"))

    def test_solve_shares_brand_with_sidebar(self):
        p = self.p
        site = {"siteName": "SICNU OJ"}
        requests = []
        def public_site(r):
            requests.append(r.request.url)
            r.fulfill(json={"data": site})
        p.route("**/api/system/public", public_site)
        self.visit("/problems")
        sidebar = p.locator(".sidebar a.brand")
        wordmark = sidebar.locator(".site-wordmark").evaluate("e => e.outerHTML")
        icon = sidebar.locator(".site-mark").get_attribute("src")
        pending = []
        p.route("**/api/problems/1001/solve*", lambda r: pending.append(r))
        with p.expect_request("**/api/problems/1001/solve*"):
            p.locator(".problem-table a.title").first.click()
        brand = p.locator(".pnav a.brand")
        self.assertEqual(brand.locator(".site-wordmark").evaluate("e => e.outerHTML"), wordmark)
        pending.pop().fulfill(json={"data": dict(solve, problem=dict(problem, type="blank"))})
        p.locator(".blank-answer-editor").wait_for()
        self.assertEqual(brand.locator(".site-mark").get_attribute("src"), icon)
        self.assertEqual(len(requests), 1)
        p.set_viewport_size({"width": 390, "height": 844})
        self.assertTrue(brand.locator(".site-wordmark").is_visible())
        self.assertTrue(p.locator(".pnav").evaluate("e => e.scrollWidth <= e.clientWidth"))
        p.route("**/logo.svg", lambda r: r.fulfill(path=dist / "favicon.svg"))
        site.update(siteName="课程 OJ", logoUrl="/logo.svg")
        p.evaluate("window.dispatchEvent(new Event('eduoj:site-changed'))")
        brand.locator('.site-mark[src="/logo.svg"]').wait_for()
        self.assertEqual(brand.locator(".name").text_content(), site["siteName"])
        p.get_by_title("题目列表", exact=True).click()
        self.assertEqual(sidebar.locator(".name").text_content(), site["siteName"])
        self.assertEqual(sidebar.locator(".site-mark").get_attribute("src"), "/logo.svg")
        self.assertEqual(len(requests), 2)

    def test_solve_exam_has_no_home_link(self):
        p = self.p
        pending = []
        p.route("**/api/problems/1001/solve*", lambda r: pending.append(r))
        p.add_init_script("localStorage.setItem('eduoj_token','test-only')")
        with p.expect_request("**/api/problems/1001/solve*"):
            p.goto("https://oj.test/courses/401/exam/402/problems/1001", wait_until="domcontentloaded")
        p.locator(".pnav").wait_for()
        self.assertEqual(p.locator(".pnav a").count(), 0)
        data = dict(solve, problem=dict(problem, type="blank"),
                    context={"examMode": True, "activityId": "403", "contextTitle": "考试"},
                    policy={"contestRunKind": "admin_test", "canSubmit": True})
        pending.pop().fulfill(json={"data": data})
        p.locator(".exam-pnav").wait_for()
        self.assertEqual(p.locator(".pnav a").count(), 0)

    def test_site_brand_custom_settings(self):
        p = self.p
        site = {"siteName": "自定义站点 OJ", "logoUrl": "/logo.svg", "faviconUrl": "/tab.png"}
        p.route("**/api/system/public", lambda r: r.fulfill(json={"data": site}))
        p.route("**/logo.svg", lambda r: r.fulfill(path=dist / "favicon.svg"))
        self.visit("/problems", login=False)
        brand = p.locator("a.brand")
        self.assertEqual(brand.locator(".name").text_content(), site["siteName"])
        self.assertEqual(brand.locator(".site-mark").get_attribute("src"), "/logo.svg")
        self.assertEqual(p.locator('link[rel=icon]').get_attribute("href"), "/tab.png")
        p.route("**/missing.svg", lambda r: r.fulfill(status=404))
        site.update(siteName="SICNU OJ", logoUrl="/missing.svg", faviconUrl="")
        p.evaluate("window.dispatchEvent(new Event('eduoj:site-changed'))")
        brand.locator(".site-wordmark").wait_for()
        brand.locator('.site-mark[src^="/favicon.svg"]').wait_for()
        self.assertTrue(p.locator('link[rel=icon]').get_attribute("href").startswith("/favicon.svg"))

    def test_captcha_retries_failed_styles_script_and_image(self):
        p = self.p
        # Fail the head stylesheet and its first replacement.
        p.route("**/captcha/css/verify.css", lambda r: r.fulfill(status=403), times=2)
        p.route("**/captcha/js/verify.js", lambda r: r.fulfill(status=403), times=1)
        pixel = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
        data = {"originalImageBase64": pixel, "jigsawImageBase64": pixel}
        p.route("**/api/captcha/get", lambda r: r.fulfill(json={"repCode": "0000", "repData": data}))
        p.route("**/api/captcha/get", lambda r: r.fulfill(status=503), times=1)
        self.visit("/login", login=False)
        p.locator(".cap-trigger").click()
        for target in ["**/captcha/js/verify.js", "**/api/captcha/get", "**/api/captcha/get"]:
            p.locator(".cap-modal [role=alert]").wait_for()
            with p.expect_request(target):
                p.get_by_role("button", name="重新加载").click()
        p.wait_for_function("document.querySelector('.cap-lib .backImg')?.naturalWidth > 0")
        self.assertFalse(p.locator(".cap-modal [role=alert]").is_visible())
        self.assertEqual(p.locator(".cap-lib .verify-move-block").count(), 1)
        self.assertEqual(p.locator(".cap-trigger.is-success").count(), 0)

    def test_boot_and_session_wait_without_table(self):
        p = self.p
        p.set_viewport_size({"width": 1440, "height": 720})
        p.add_init_script("localStorage.setItem('eduoj_token','test-only')")
        scripts, session = [], []
        p.route("**/assets/index-*.js", lambda r: scripts.append(r), times=1)
        p.route("**/api/auth/me", lambda r: session.append(r))
        with p.expect_request("**/assets/index-*.js"):
            p.goto("https://oj.test/", wait_until="commit")
        wait = p.get_by_role("status", name="正在加载页面")
        wait.wait_for()
        self.assertIn(p.locator('link[rel=icon]').get_attribute("href"),
                      wait.evaluate("e => getComputedStyle(e, '::before').backgroundImage"))
        self.assertEqual(p.locator(".skeleton, .sidebar").count(), 0)
        self.assertEqual(wait.bounding_box()["height"], 720)
        self.screenshot("startup")
        with p.expect_request("**/api/auth/me"):
            route(scripts.pop())
        p.set_viewport_size({"width": 390, "height": 844})
        p.emulate_media(reduced_motion="reduce")
        wait.wait_for()
        self.assertEqual(wait.evaluate(
            "e => getComputedStyle(e, '::after').animationName"), "none")
        self.assertEqual(p.locator(".skeleton, .sidebar").count(), 0)
        self.assertTrue(p.evaluate("document.documentElement.scrollWidth <= innerWidth"))
        self.screenshot("session-mobile")
        session.pop().fulfill(json={"data": None})
        p.locator(".pset").wait_for()
        # 游客从首页转到题库时允许顶部进度条短暂显示，整页占位必须已卸载。
        self.assertEqual(p.locator(".page-loading:not(.page-loading-bar)").count(), 0)
        p.wait_for_url("**/problems")
        p.locator(".page-loading").wait_for(state="detached")

    def watch_navigation(self):
        # Detect even a brief appearance of the full-screen fallback after boot.
        self.p.evaluate("""() => {
            window.fullPageWaits = 0;
            new MutationObserver(records => {
                for (const r of records) for (const node of r.addedNodes) {
                    if (node.matches?.('.page-loading:not(.page-loading-bar)')) window.fullPageWaits++;
                }
            }).observe(document.body, {childList:true, subtree:true});
        }""")

    def assert_no_reload(self):
        self.assertEqual(self.p.evaluate("window.fullPageWaits"), 0)
        self.assertEqual(self.p.locator(".page-loading").count(), 0)

    def test_account_menu_stats_and_profile_shortcuts(self):
        p = self.p
        pending = []
        p.route("**/api/users/me/stats", lambda r: pending.append(r), times=1)
        self.visit("/problems")
        self.watch_navigation()
        self.assertFalse(pending)
        trigger = p.get_by_role("button", name="账号菜单")
        panel = p.get_by_role("region", name="我的账号")
        trigger.focus()
        with p.expect_request("**/api/users/me/stats"):
            trigger.press("Enter")
        panel.locator(".sk-bar").first.wait_for()
        self.assertTrue(panel.get_by_text("个人主页").is_visible())
        pending.pop().fulfill(json={"data": {"solvedCount": 0, "totalSubmissions": 27, "rating": 1510}})
        panel.get_by_text("1510").wait_for()
        self.assertEqual(panel.locator("dd").all_text_contents(), ["0", "27", "1510"])
        panel.get_by_text("个人主页").focus()
        p.keyboard.press("Escape")
        panel.wait_for(state="detached")
        self.assertTrue(trigger.evaluate("el => el === document.activeElement"))
        trigger.click()
        panel.get_by_text("编辑资料").click()
        dialog = p.get_by_role("dialog", name="编辑资料")
        dialog.wait_for()
        p.wait_for_load_state("networkidle")
        before = calls.count(("GET", "/api/users/me/stats"))
        dialog.get_by_role("button", name="关闭", exact=True).click()
        p.wait_for_url("**/profile")
        p.wait_for_load_state("networkidle")
        self.assertEqual(calls.count(("GET", "/api/users/me/stats")), before)
        self.assert_no_reload()

    def test_account_menu_mobile_retry_and_logout(self):
        p = self.p
        p.set_viewport_size({"width": 320, "height": 480})
        p.route("**/api/auth/me", lambda r: r.fulfill(json={"data": dict(
            user, realName="很长的姓名" * 6, username="longname" * 8, role="user", roles=["user"])}))
        self.visit("/problems")
        trigger = p.get_by_role("button", name="账号菜单")
        panel = p.get_by_role("region", name="我的账号")
        bad.add("/api/users/me/stats")
        trigger.click()
        panel.get_by_text("重试").wait_for()
        self.assertTrue(panel.evaluate("""el => el.scrollWidth === el.clientWidth &&
            el.getBoundingClientRect().right <= innerWidth && el.getBoundingClientRect().left >= 0"""))
        bad.remove("/api/users/me/stats")
        p.route("**/api/users/me/stats", lambda r: r.fulfill(json={"data": {"solvedCount": 17}}))
        panel.get_by_text("重试").click()
        panel.get_by_text("17", exact=True).wait_for()
        p.locator(".topbar .crumb").click()
        panel.wait_for(state="detached")
        trigger.click()
        with p.expect_request("**/api/auth/logout"):
            panel.get_by_text("退出登录").click()
        p.wait_for_url("**/login")
        self.assertEqual(p.locator(".account-menu").count(), 0)

    def test_all_sidebar_pages_keep_shell_with_slow_apis(self):
        p = self.p
        self.visit("/problems")
        self.watch_navigation()
        pending = []
        p.route("**/api/**", lambda r: pending.append(r))
        links = p.locator(".sidebar a.nav-item")
        paths = links.evaluate_all("els => els.map(e => e.getAttribute('href'))")
        self.assertIn("/super/system", paths)
        for path in paths + ["/problems"]:
            with self.subTest(path=path):
                p.locator(f'.sidebar a.nav-item[href="{path}"]').click()
                p.wait_for_function("""path =>
                    location.pathname === path && !document.querySelector('.page-loading') &&
                    document.querySelector('main')?.inert === false &&
                    document.querySelector('.nav-item.active')?.getAttribute('href') === path
                """, arg=path)
                self.assert_no_reload()
                main = p.locator("main")
                self.assertTrue(main.is_visible())
                self.assertNotIn("页面出错了", main.inner_text())
                self.assertTrue(main.evaluate("el => !!(el.innerText.trim() || el.querySelector('.skeleton'))"))

    def test_problem_link_history_and_slow_statement(self):
        p = self.p
        self.visit("/problems?type=program")
        self.watch_navigation()
        modules, statements = [], []
        p.route("**/assets/solvePage-*.js", lambda r: modules.append(r))
        p.route("**/api/problems/1001/solve*", lambda r: statements.append(r))
        link = p.locator(".problem-table a.title").first
        with p.expect_request("**/assets/solvePage-*.js"):
            link.click()
        p.locator(".page-loading-bar").wait_for()
        self.assertTrue(p.locator(".pset").is_visible())
        p.go_back()
        p.locator(".page-loading-bar").wait_for(state="detached")
        self.assertEqual(urlparse(p.url).query, "type=program")
        p.go_forward()
        p.locator(".page-loading-bar").wait_for()
        self.assertTrue(p.locator(".pset").is_visible())
        with p.expect_request("**/api/problems/1001/solve*"):
            route(modules.pop())
        p.locator(".pnav").wait_for()
        p.locator(".stage .skeleton-detail").wait_for()
        self.assert_no_reload()
        self.screenshot("solve-pending")
        statements.pop().fulfill(json={"data": dict(solve, problem=dict(problem, type="blank"))})
        p.locator(".blank-answer-editor").wait_for()
        p.go_back()
        link.wait_for()
        self.assertEqual(urlparse(p.url).query, "type=program")
        self.assertEqual(calls.count(("GET", "/api/auth/me")), 1)
        self.assert_no_reload()

    def test_mobile_submission_link_and_return(self):
        p = self.p
        p.set_viewport_size({"width": 390, "height": 844})
        self.visit("/submissions")
        self.watch_navigation()
        pending = []
        p.route("**/api/problems/1001/solve*", lambda r: pending.append(r))
        with p.expect_request("**/api/problems/1001/solve*"):
            p.locator(".sub-tr a.title").first.click()
        p.locator(".pnav").wait_for()
        self.assertEqual(p.locator('[role="dialog"]').count(), 0)
        self.assertTrue(p.evaluate("document.documentElement.scrollWidth <= innerWidth"))
        self.screenshot("solve-pending-mobile")
        p.get_by_title("题目列表", exact=True).click()
        p.locator(".pset").wait_for()
        route(pending.pop())
        p.wait_for_load_state("networkidle")
        self.assertEqual(urlparse(p.url).path, "/problems")
        self.assertEqual(calls.count(("GET", "/api/auth/me")), 1)
        self.assert_no_reload()

    def test_dashboard_merges_every_contest_page_with_course_todos(self):
        from urllib.parse import parse_qs
        p = self.p
        def contests(r):
            params = parse_qs(urlparse(r.request.url).query)
            status = params["status"][0]
            page = int(params["pageNo"][0])
            item = {"id": str(page), "status": status, "title": "参赛任务" + str(page),
                    "startAt": "2026-12-01T00:00:00Z", "endAt": "2027-01-01T00:00:00Z", "participants": 1}
            r.fulfill(json={"data": {"items": [item] if status == "running" else [],
                                     "pageNo": page, "pageSize": 1, "total": 2 if status == "running" else 0}})
        p.route("**/api/contests?*", contests)
        p.route("**/api/courses/my-todos", lambda r: r.fulfill(json={"data": [
            {"id": "1", "courseId": "1", "courseName": "Python", "title": "第一周", "type": "homework",
             "endsAt": "2020-01-01T00:00:00Z", "problemCount": 2}]}))
        self.visit("/")
        p.get_by_text("1 项作业/考试 · 2 场比赛", exact=True).wait_for()
        self.assertEqual(p.locator(".task-row").count(), 3)
        self.assertIn("可补交", p.locator(".task-row").first.inner_text())

    def test_dashboard_partial_failure_does_not_claim_empty_todos(self):
        p = self.p
        p.route("**/api/courses/my-todos", lambda r: r.fulfill(status=503, json={
            "error": {"code": "TEMP", "message": "课程暂不可用"}}))
        self.visit("/")
        p.get_by_text("课程待办加载失败", exact=True).wait_for()
        self.assertEqual(p.get_by_text("暂无待办任务", exact=True).count(), 0)
        self.assertEqual(p.get_by_text("个人统计加载失败", exact=True).count(), 1)

    def test_course_overview_distinguishes_manager_and_student(self):
        p = self.p
        course = {"id": "481", "myRole": "owner", "status": "published", "memberCount": 0, "name": "Python"}
        stats = {"homeworkCount": 1, "examCount": 1, "pendingCount": 0, "gradedCount": 1,
                 "problemCount": 2, "classAvgScore": None, "assignmentScores": [], "mySolved": 0}
        p.route("**/api/courses/481", lambda r: r.fulfill(json={"data": course}))
        p.route("**/api/courses/481/stats", lambda r: r.fulfill(json={"data": stats}))
        self.visit("/course/481")
        card = p.locator(".hero-stats .stat").first
        self.assertIn("已批改", card.inner_text())
        self.assertEqual(card.locator(".num").inner_text(), "1")
        self.assertNotIn("待完成", card.inner_text())
        course["myRole"] = "student"
        p.route("**/api/auth/me", lambda r: r.fulfill(json={"data": dict(user, role="user", roles=["user"])}))
        self.visit("/course/481")
        self.assertIn("课程待办", card.inner_text())
        self.assertEqual(card.locator(".num").inner_text(), "0")
        self.assertIn("共 2 次作业/考试", card.inner_text())

    def test_search_course_homework_and_problem_context(self):
        from urllib.parse import parse_qs
        p = self.p
        course = {"id": "401", "name": "算法课", "myRole": "student", "status": "active"}
        homework = {"id": "402", "title": "图论作业", "type": "homework", "status": "published"}
        search = {key: [] for key in ("problems", "contests", "practices", "collections",
                                      "users", "announcements", "tags")}
        search["courses"] = [course]
        for path, data in {
            "search?*": search, "courses/401": course,
            "courses/401/assignments": [homework], "assignments/402": homework,
            "assignments/402/problems": [{"label": "A", "problemId": "1001", "title": "图论题"}],
            "assignments/402/standings": {"rows": [], "problemStats": []},
        }.items():
            p.route("**/api/" + path, lambda r, *, value=data: r.fulfill(json={"data": value}))
        self.visit("/problems")
        self.watch_navigation()
        field = p.locator(".gsearch input")
        field.fill("算法课")
        p.locator(".gsearch-drop").wait_for()
        modules = []
        p.route("**/assets/*.js", lambda r: modules.append(r), times=1)
        with p.expect_request("**/assets/*.js"):
            field.press("Enter")
        p.locator(".page-loading-bar").wait_for()
        self.assertTrue(p.locator(".pset").is_visible())
        route(modules.pop())
        p.get_by_role("link", name="图论作业").click()
        solve_url = "**/api/problems/1001/solve*"
        pending = []
        p.route(solve_url, lambda r: pending.append(r))
        with p.expect_request(solve_url) as req:
            p.get_by_role("link", name="去解题").click()
        self.assertEqual(urlparse(p.url).path, "/courses/401/homework/402/problems/1001")
        self.assertEqual(parse_qs(urlparse(req.value.url).query),
                         {"contextType": ["homework"], "contextId": ["402"]})
        p.locator(".stage .skeleton-detail").wait_for()
        pending.pop().fulfill(status=403, json={"error": {"message": "无权查看"}})
        p.get_by_text("无权查看", exact=False).first.wait_for()
        p.locator("main a[href='/courses/401/homework/402']").click()
        p.locator(".homework-hero").wait_for()
        self.assertEqual(calls.count(("GET", "/api/auth/me")), 1)
        self.assert_no_reload()

    def test_contest_card_loading_and_missing_return(self):
        p = self.p
        contest = {"id": "57", "title": "周末赛", "format": "ACM", "status": "ended",
                   "startAt": "2026-06-01T00:00:00Z", "endAt": "2026-06-01T03:00:00Z"}
        p.route("**/api/contests?*", lambda r: r.fulfill(json={"data": {"items": [contest], "total": 1}}))
        self.visit("/contests", login=False)
        self.watch_navigation()
        pending = []
        p.route("**/api/contests/57", lambda r: pending.append(r))
        link = p.locator(".cc-title a").first
        with p.expect_request("**/api/contests/57"):
            link.click()
        p.locator(".skeleton-detail").wait_for()
        self.assertTrue(p.locator(".sidebar").is_visible())
        self.assertEqual(len(pending), 1)
        pending.pop().fulfill(status=404, json={"error": {"code": "NOT_FOUND", "message": "比赛不存在"}})
        p.get_by_role("link", name="返回比赛列表").click()
        link.wait_for()
        self.assert_no_reload()

    def test_contest_initial_request_and_phase_changes(self):
        p = self.p
        requests = []
        contest = {"id": "58", "title": "阶段切换", "format": "ACM", "access": {"canViewContent": False},
                   "startAt": "2026-06-01T01:00:00Z", "endAt": "2026-06-01T03:00:00Z"}
        p.add_init_script("Date.now = () => Date.parse('2026-06-01T00:00:00Z')")

        def reply(r):
            requests.append(r.request.url)
            phase = ["waiting", "running", "ended"][min(len(requests) - 1, 2)]
            r.fulfill(json={"data": dict(contest, status=phase)})

        endpoint = "**/api/contests/58"
        p.route(endpoint, reply)
        self.visit("/contests/58", login=False)
        p.get_by_role("heading", name="阶段切换").wait_for()
        self.assertEqual(len(requests), 1)
        for hour in ["02", "04"]:
            with p.expect_request(endpoint):
                p.evaluate(f"Date.now = () => Date.parse('2026-06-01T{hour}:00:00Z')")
        p.locator(".contest-head .cd", has_text="已结束").wait_for()
        self.assertEqual(len(requests), 3)
        self.assertNotIn(("GET", "/api/contests/58/problems"), calls)

    def test_activity_empty_action_and_back_link(self):
        p = self.p
        self.visit("/super/activities")
        self.watch_navigation()
        p.get_by_role("button", name="新建活动").click()
        p.get_by_role("heading", name="新建活动").wait_for()
        p.get_by_role("link", name="返回列表").click()
        p.get_by_role("heading", name="活动管理").wait_for()
        self.assertEqual(calls.count(("GET", "/api/auth/me")), 1)
        self.assert_no_reload()

    def test_auth_links_keep_content_and_native_modifiers(self):
        p = self.p
        self.visit("/problems", login=False)
        self.watch_navigation()
        login = p.locator('.topbar a[href="/login"]')
        # Observe the event after React, cancelling native browser behavior in this test only.
        self.assertFalse(login.evaluate("""el => {
            let blocked;
            window.addEventListener('click', e => { blocked = e.defaultPrevented; e.preventDefault() }, {once:true});
            el.dispatchEvent(new MouseEvent('click', {bubbles:true, cancelable:true, ctrlKey:true}));
            return blocked;
        }"""))
        login.click()
        forgot = p.get_by_role("link", name="忘记密码？")
        forgot.wait_for()
        pending = []
        p.route("**/assets/*.js", lambda r: pending.append(r), times=1)
        with p.expect_request("**/assets/*.js"):
            forgot.click()
        p.locator(".page-loading-bar").wait_for()
        self.assertTrue(p.locator(".cap-trigger").is_visible())
        route(pending.pop())
        p.get_by_role("link", name="返回登录").click()
        p.locator(".cap-trigger").wait_for()
        p.locator(".skip-login").click()
        p.locator(".pset").wait_for()
        self.assert_no_reload()

    def test_route_wait_keeps_navigation(self):
        p = self.p
        self.visit("/problems", login=False)
        pending = []
        p.route("**/assets/*.js", lambda r: pending.append(r), times=1)
        with p.expect_request("**/assets/*.js"):
            p.locator(".sidebar").get_by_text("活动报名", exact=True).click()
        wait = p.locator(".page-loading-bar")
        wait.wait_for()
        self.assertLessEqual(wait.bounding_box()["height"], 4)
        self.assertTrue(p.locator(".topbar").is_visible())
        self.assertEqual(p.locator(".nav-item.active").inner_text(), "活动报名")
        self.assertTrue(p.locator(".pset").is_visible())
        self.assertTrue(p.locator("main").evaluate("el => el.inert"))
        self.assertEqual(p.locator(".skeleton").count(), 0)
        p.locator(".sidebar").get_by_text("题库", exact=True).click(trial=True)
        self.screenshot("route-loading")
        route(pending.pop())
        p.get_by_role("heading", name="活动报名").wait_for()
        self.assertFalse(wait.is_visible())
        self.assertFalse(p.locator("main").evaluate("el => el.inert"))

    def test_menu_respects_unsaved_edits(self):
        p = self.p
        practice = {"id": "42", "title": "原练习", "visibility": "public", "problems": []}
        p.route("**/api/practices/42", lambda r: r.fulfill(json={"data": practice}))
        self.visit("/admin/practices/42/edit")
        title = p.get_by_label("练习名称", exact=True)
        title.fill("尚未保存的练习")
        p.locator(".sidebar").get_by_text("题库", exact=True).click()
        p.get_by_text("有未保存的修改", exact=True).wait_for()
        p.get_by_role("button", name="取消", exact=True).click()
        self.assertEqual(urlparse(p.url).path, "/admin/practices/42/edit")
        self.assertEqual(title.input_value(), "尚未保存的练习")
        self.assertFalse(p.locator("main").evaluate("el => el.inert"))

    def test_mobile_menu_latest_click_wins(self):
        p = self.p
        p.set_viewport_size({"width": 390, "height": 844})
        self.visit("/problems")
        pending = []
        p.route("**/assets/*.js", lambda r: pending.append(r), times=1)

        def choose(name):
            p.get_by_role("button", name="打开导航菜单").click()
            p.locator(".sidebar").get_by_text(name, exact=True).click()
            p.locator(".app.nav-open").wait_for(state="detached")

        with p.expect_request("**/assets/*.js"):
            choose("活动报名")
        p.locator(".page-loading-bar").wait_for()
        self.assertTrue(p.locator(".pset").is_visible())
        choose("提交中心")
        p.get_by_role("heading", name="提交中心", exact=True).wait_for()
        p.locator(".sub-tr").first.wait_for()
        route(pending.pop())
        p.wait_for_load_state("networkidle")
        self.assertEqual(urlparse(p.url).path, "/submissions")
        self.assertEqual(p.locator(".nav-item.active").inner_text(), "提交中心")
        self.assertEqual(p.locator(".page-loading").count(), 0)
        self.assertEqual(calls.count(("GET", "/api/auth/me")), 1)
        self.assertNotIn(("GET", "/api/activities"), calls)

    def test_skeleton_then_error_retry_and_empty(self):
        p = self.p
        p.set_viewport_size({"width": 390, "height": 844})
        p.emulate_media(reduced_motion="reduce")
        pending = []
        p.route("**/api/activities?*", lambda r: pending.append(r))
        with p.expect_request("**/api/activities?*"):
            p.goto("https://oj.test/activities", wait_until="domcontentloaded")
        skeleton = p.locator(".skeleton-cards")
        skeleton.wait_for()
        self.assertEqual(p.locator(".empty-state").count(), 0)
        self.assertNotIn("共 0 个活动", p.locator(".page-head").inner_text())
        self.assertEqual(skeleton.locator(".sk-bar").first.evaluate(
            "el => getComputedStyle(el).animationName"), "none")
        self.assertTrue(p.evaluate("document.documentElement.scrollWidth <= innerWidth"))
        self.screenshot("activity-loading")
        pending.pop().fulfill(status=503, json={"error": {"message": "服务暂不可用"}})
        p.get_by_text("列表加载失败").wait_for()
        with p.expect_request("**/api/activities?*"):
            p.get_by_role("button", name="重新加载").click()
        skeleton.wait_for()
        pending.pop().fulfill(json={"data": {"items": [], "total": 0}})
        p.get_by_text("暂无活动", exact=True).wait_for()
        self.assertFalse(skeleton.is_visible())
        self.assertEqual(p.locator(".pager").count(), 0)
        self.screenshot("activity-empty")
        with p.expect_request("**/api/activities?*"):
            p.get_by_role("button", name="报名中", exact=True).click()
        skeleton.wait_for()
        pending.pop().fulfill(json={"data": {"items": [], "total": 0}})
        p.get_by_text("没有符合条件的活动", exact=True).wait_for()
        with p.expect_request("**/api/activities?*"):
            p.get_by_role("button", name="清除筛选").click()
        skeleton.wait_for()
        pending.pop().fulfill(json={"data": {"items": [], "total": 0}})
        p.get_by_text("暂无活动", exact=True).wait_for()
        self.assertEqual(p.locator(".page-head .segmented .active").inner_text(), "全部")

    def test_empty_later_page_can_return_to_first(self):
        p = self.p
        items = [{"id": str(i), "title": f"活动{i}", "phase": "open",
                  "startAt": "2026-12-30T05:00:00Z", "endAt": "2026-12-30T07:00:00Z"}
                 for i in range(9)]
        results = iter([{"items": items, "total": 10}, {"items": [], "total": 0},
                        {"items": [], "total": 0}])
        p.route("**/api/activities?*", lambda r: r.fulfill(json={"data": next(results)}))
        self.visit("/activities")
        pager = p.locator(".pager")
        pager.get_by_role("button", name="下一页").click()
        p.get_by_text("暂无活动", exact=True).wait_for()
        self.assertNotIn("第", pager.inner_text())
        pager.get_by_role("button", name="上一页").click()
        pager.wait_for(state="hidden")
        p.get_by_text("暂无活动", exact=True).wait_for()

    def test_submission_access_missing_and_retry(self):
        p = self.p
        detail = "**/api/submissions/S123"
        p.route(detail + "/code", lambda r: r.fulfill(json={"data": "private-code-marker"}))
        p.route(detail, lambda r: r.fulfill(status=403, json={
            "error": {"code": "FORBIDDEN", "message": "无权访问该提交"}}))
        self.visit("/submissions")
        row = p.locator(".sub-index-cell").first
        dialog = p.get_by_role("dialog", name="提交详情")
        row.click()
        dialog.get_by_text("无权查看提交详情", exact=True).wait_for()
        for text in ["加载失败", "重判", "重试", "前往登录", "private-code-marker"]:
            self.assertNotIn(text, dialog.inner_text())
        self.assertEqual(p.evaluate("localStorage.getItem('eduoj_token')"), "test-only")
        self.assertNotIn(("POST", "/api/auth/refresh"), calls)
        p.keyboard.press("Escape")
        p.route(detail, lambda r: r.fulfill(status=404, json={"error": {"message": "提交不存在"}}))
        row.click()
        dialog.get_by_text("提交详情不存在").wait_for()
        self.assertNotIn("无权", dialog.inner_text())
        p.keyboard.press("Escape")
        p.route(detail, lambda r: r.fulfill(status=503))
        row.click()
        dialog.get_by_text("提交详情加载失败").wait_for()
        p.route(detail, lambda r: r.fulfill(json={"data": api["/api/submissions"][0]}))
        dialog.get_by_role("button", name="重试").click()
        dialog.locator(".submission-detail-loaded").wait_for()
        self.assertNotIn("加载失败", dialog.inner_text())

    def test_submission_code_only_retry(self):
        p = self.p
        detail = "/api/submissions/S123"
        api[detail] = api["/api/submissions"][0]
        self.addCleanup(api.pop, detail)
        bad.add(detail + "/code")
        self.visit("/submissions")
        p.locator(".sub-index-cell").first.click()
        dialog = p.get_by_role("dialog", name="提交详情")
        dialog.get_by_text("提交代码加载失败").wait_for()
        self.assertTrue(dialog.locator(".submission-detail-loaded").is_visible())
        p.route("**" + detail + "/code", lambda r: r.fulfill(json={"data": "int main() {}"}))
        dialog.get_by_role("button", name="重试").click()
        dialog.get_by_text("int main() {}", exact=True).wait_for()
        self.assertEqual(calls.count(("GET", detail)), 1)

    def test_submission_expired_session(self):
        p = self.p
        p.route("**/api/submissions/S123", lambda r: r.fulfill(status=401, json={
            "error": {"code": "UNAUTHORIZED", "message": "登录已过期"}}))
        self.visit("/submissions")
        p.locator(".sub-index-cell").first.click()
        p.wait_for_url("**/login")
        self.assertIsNone(p.evaluate("localStorage.getItem('eduoj_token')"))
        self.assertEqual(p.get_by_text("无权查看提交详情").count(), 0)

    def test_guest_submission_access(self):
        p = self.p
        p.route("**/api/submissions/S123*", lambda r: r.fulfill(status=403, body="Forbidden"))
        self.visit("/submissions", login=False)
        p.locator(".sub-index-cell").first.click()
        dialog = p.get_by_role("dialog", name="提交详情")
        dialog.get_by_text("请登录后查看提交详情").wait_for()
        dialog.get_by_role("link", name="前往登录").click()
        p.wait_for_url("**/login")

    def test_solve_history_access(self):
        p = self.p
        p.route("**/api/submissions/S123*", lambda r: r.fulfill(status=403, json={}))
        self.visit("/problems/1001")
        p.locator(".ptab", has_text="提交记录").click()
        p.locator(".submission-row").first.click()
        p.get_by_text("无权查看提交详情", exact=True).wait_for()
        self.assertEqual(p.get_by_text("提交详情加载失败").count(), 0)
        self.assertTrue(p.locator(".submission-list").is_visible())

    def test_permission_states_across_resources(self):
        p = self.p
        for path, endpoint, label in [
            ("/activities/41", "activities/41", "活动"),
            ("/contests/41", "contests/41", "比赛"),
            ("/course/41", "courses/41", "课程"),
            ("/courses/41/homework/42", "assignments/42", "作业"),
            ("/courses/41/exam/43", "assignments/43", "考试"),
            ("/practices/41", "practices/41", "练习"),
            ("/collections/41", "practice-collections/41", "合集"),
            ("/admin/practices/41/edit", "practices/41", "练习"),
            ("/super/activities/41/edit", "admin/activities/41", "活动"),
            ("/notifications", "notifications?*", "通知"),
            ("/activities", "activities?*", "列表"),
        ]:
            with self.subTest(path=path):
                p.route("**/api/" + endpoint, lambda r: r.fulfill(status=403, json={
                    "error": {"message": "仅指定成员可访问", "code": "FORBIDDEN"}}))
                self.visit(path)
                main = p.locator("main")
                self.assertIn("无权查看" + label, main.inner_text())
                self.assertIn("仅指定成员可访问", main.inner_text())
                for text in ["不存在", "加载失败", "重新加载", "保存修改"]:
                    self.assertNotIn(text, main.inner_text())
                self.assertEqual(urlparse(p.url).path, path)

    def test_permission_account_search_and_partial_dashboard(self):
        p = self.p
        def forbid(r):
            r.fulfill(status=403, json={"error": {"code": "FORBIDDEN", "message": "当前账号没有操作权限"}})

        p.route("**/api/users/me/stats", forbid)
        self.visit("/problems")
        p.get_by_role("button", name="账号菜单").click()
        panel = p.get_by_role("region", name="我的账号")
        panel.get_by_text("当前账号没有操作权限").wait_for()
        self.assertEqual(panel.get_by_text("重试").count(), 0)
        p.keyboard.press("Escape")
        p.route("**/api/search?*", forbid)
        p.locator(".gsearch input").fill("A+B")
        p.locator(".gsearch-drop").get_by_text("当前账号没有操作权限").wait_for()

        p.route("**/api/courses/my-todos", forbid)
        self.visit("/")
        p.get_by_text("无权查看课程待办", exact=True).wait_for()
        p.get_by_text("无权查看个人统计", exact=True).wait_for()
        self.assertEqual(p.get_by_text("暂无待办任务").count(), 0)

    def test_permission_revoked_during_practice_refresh(self):
        p = self.p
        endpoint = "**/api/practices/71"
        practice = {"id": "71", "title": "仅成员可见练习", "status": "open",
                    "visibility": "private", "problems": [], "access": {"canViewProblems": True}}
        p.route(endpoint, lambda r: r.fulfill(json={"data": practice}))
        self.visit("/practices/71")
        title = p.get_by_role("heading", name=practice["title"])
        title.wait_for()

        def refresh(handler):
            p.route(endpoint, handler, times=1)
            with p.expect_response(endpoint):
                p.evaluate("document.dispatchEvent(new Event('visibilitychange'))")

        refresh(lambda r: r.fulfill(status=503))
        p.wait_for_load_state("networkidle")
        self.assertTrue(title.is_visible())
        refresh(lambda r: r.fulfill(status=403, json={"error": {"message": "已退出练习"}}))
        p.get_by_text("无权查看练习", exact=True).wait_for()
        self.assertEqual(title.count(), 0)
        visible_before_success = []

        def restore(r):
            visible_before_success.append(title.count())
            r.fulfill(json={"data": practice})

        refresh(restore)
        self.assertEqual(visible_before_success, [0])
        title.wait_for()

    def test_permission_write_keeps_draft_and_reason(self):
        p = self.p
        self.visit("/problems/1001")
        p.locator(".ptab", has_text="讨论").click()
        p.locator(".composer-collapsed").click()
        content = p.locator(".discussion-composer textarea")
        content.fill("保留这条内容")
        p.route("**/api/problems/1001/discussions*", lambda r: r.fulfill(
            status=403, json={"error": {"code": "DISCUSSION_DISABLED", "message": "讨论区已关闭"}}))
        p.get_by_text("发布讨论", exact=True).click()
        p.get_by_text("讨论区已关闭", exact=True).wait_for()
        self.assertEqual(content.input_value(), "保留这条内容")
        self.assertEqual(p.get_by_text("讨论已发布").count(), 0)

    def test_submission_drawer_progress_and_focus(self):
        p = self.p
        pending = {}
        for part in ["S123", "S123/code"]:
            p.route("**/api/submissions/" + part, lambda r: pending.update({urlparse(r.request.url).path: r}))
        self.visit("/submissions")
        detail = "/api/submissions/S123"
        with p.expect_request("**" + detail), p.expect_request("**" + detail + "/code"):
            p.locator(".sub-index-cell").first.click()
        dialog = p.get_by_role("dialog", name="提交详情")
        dialog.locator(".skeleton-submission").wait_for()
        self.assertTrue(dialog.evaluate("el => el === document.activeElement && getComputedStyle(el).outlineStyle === 'none'"))
        pending[detail].fulfill(json={"data": api["/api/submissions"][0]})
        dialog.locator(".submission-detail-loaded .skeleton-code").wait_for()
        pending[detail + "/code"].fulfill(status=403, json={"error": {"message": "无权查看"}})
        dialog.locator(".code-denied").wait_for()
        self.assertEqual(dialog.locator(".skeleton").count(), 0)
        self.screenshot("submission-drawer")
        p.keyboard.press("Tab")
        self.assertTrue(dialog.get_by_role("button", name="关闭").evaluate(
            "el => el === document.activeElement && getComputedStyle(el).outlineStyle !== 'none'"))
        p.keyboard.press("Escape")
        dialog.wait_for(state="hidden")

    def test_activity_edit_retries_one_atomic_request(self):
        item = "/api/problems/1001"
        managed = "/api/contests/ct-edit/manage"
        target = "/api/contests/ct-edit/problems/1001"
        api[item] = {**problem, "id": "P1001", "kind": "context", "displayIndex": "old", "tags": []}
        api[managed] = {"problems": [{"problemId": "1001", "label": "A"}]}
        self.addCleanup(api.pop, item)
        self.addCleanup(api.pop, managed)
        writes = []

        def submit(r):
            writes.append(r.request.post_data_json)
            if len(writes) == 1:
                return r.fulfill(status=409, json={"error": {"code": "CONFLICT", "message": "题号已被占用"}})
            return r.fulfill(json={"data": api[managed]})

        self.p.route("**" + target, submit)
        self.visit("/super/contests/ct-edit/problems/P1001/edit")
        label = self.p.get_by_placeholder("A / 1（可不填）")
        title = self.p.get_by_placeholder("两数之和", exact=True)
        self.assertEqual("A", label.input_value())
        title.fill("修改后的题目")
        label.fill("b")
        save = self.p.get_by_role("button", name="保存", exact=True)
        save.click()
        self.p.get_by_text("题号已被占用", exact=False).first.wait_for()
        self.assertEqual("修改后的题目", title.input_value())
        label.fill("c")
        save.click()
        self.p.get_by_text("题目已更新").first.wait_for()
        self.assertEqual(["B", "C"], [write["label"] for write in writes])
        for write in writes:
            self.assertEqual("修改后的题目", write["content"]["title"])
            self.assertNotIn("displayIndex", write["content"])
        self.assertNotIn(("PATCH", item), calls)

    def test_grade_retry_and_recompute(self):
        task = "/api/assignments/402"
        scores = task + "/statistics"
        api[task] = {
            "id": "402", "courseId": "401", "title": "期末考试", "type": "exam",
            "status": "published", "endsAt": "2024-01-01T10:00:00Z",
        }
        api["/api/courses/401"] = {"id": "401", "name": "测试课程", "myRole": "owner"}
        api[scores] = {"rows": [], "problemStats": []}
        bad.add(scores)
        self.visit("/super/courses/401/assignments/402/edit?tab=scores")
        self.p.get_by_text("成绩加载失败", exact=True).wait_for()
        self.assertEqual(self.p.get_by_text("还没有成绩").count(), 0)
        bad.remove(scores)
        self.p.get_by_role("button", name="重新加载成绩").click()
        self.p.get_by_text("还没有成绩", exact=True).wait_for()
        self.p.get_by_role("button", name="发布考试成绩").click()
        api[task]["status"] = "graded"
        api[task + "/grade"] = api[task]
        api[scores]["rows"] = [{"userId": "33", "realName": "成绩学生", "totalScore": 40}]
        self.p.get_by_role("button", name="确认", exact=True).click()
        self.p.get_by_role("cell", name="40", exact=True).wait_for()
        self.assertEqual(calls.count(("POST", task + "/grade")), 1)

    def test_grade_cells_and_csv_download(self):
        task = "/api/assignments/404"
        api[task] = {
            "id": "404", "courseId": "401", "title": "练习作业", "type": "homework", "status": "published",
        }
        api["/api/courses/401"] = {"id": "401", "name": "测试课程", "myRole": "owner"}
        api[task + "/statistics"] = {
            "problemStats": [{"label": label} for label in "ABC"],
            "rows": [
                {"userId": "34", "realName": "提交学生", "totalScore": 0, "cells": {
                    "A": {"state": "score", "score": 0},
                    "B": {"state": "pend", "score": 0},
                    "C": {"state": "empty", "score": 0},
                }},
                {"userId": "35", "realName": "缺席学生", "totalScore": 0, "cells": {}},
            ],
        }
        csv = "userId,realName,totalScore,A,B,C\n34,提交学生,0,0,PEND,\n35,缺席学生,0,,,\n"
        api[task + "/export"] = csv
        self.visit("/super/courses/401/assignments/404/edit?tab=scores")
        row = self.p.get_by_role("row").filter(has_text="提交学生")
        row.wait_for()
        self.assertEqual(row.locator("td").all_text_contents()[1:], ["0", "2/3", "0", "判题中", "-"])
        self.p.get_by_role("cell", name="0/3", exact=True).wait_for()
        with self.p.expect_download() as download:
            self.p.get_by_role("button", name="导出 CSV").click()
        self.assertEqual(download.value.suggested_filename, "assignment-404-scores.csv")
        self.assertEqual(download.value.path().read_text(encoding="utf-8-sig"), csv)

    def test_statement_before_editor(self):
        p = self.p
        pending = []
        statement = []
        draft = {"language": "python3", "code": "print(12345)"}
        data = dict(solve, myDraft=draft, policy={"canSubmit": True, "usedSubmissions": 0})
        p.route("**/api/problems/1001/solve*", lambda r: statement.append(r))
        p.route("**/assets/monaco-*.js", lambda r: pending.append(r))
        p.add_init_script("localStorage.setItem('eduoj_token','test-only')")
        with p.expect_request("**/api/problems/1001/solve*"):
            p.goto("https://oj.test/problems/1001", wait_until="domcontentloaded")
        p.get_by_role("status", name="正在加载题目").wait_for()
        self.assertTrue(p.locator(".pnav").is_visible())
        self.assertTrue(p.locator(".stage .skeleton-detail").is_visible())
        self.assertEqual(p.locator(".page-loading:not(.page-loading-bar)").count(), 0)
        with p.expect_request("**/assets/monaco-*.js"):
            statement.pop().fulfill(json={"data": data})
        loading = p.locator(".editor [role=status]", has_text="正在加载代码编辑器")
        loading.wait_for()
        p.locator(".desc", has_text="请计算它们的和").wait_for()
        p.locator(".desc .eg", has_text="1 2").wait_for()
        submit = p.locator(".ed-foot").get_by_role("button", name="提交", exact=True)
        self.assertTrue(submit.is_disabled())
        self.assertEqual(len(pending), 1)
        route(pending.pop())
        p.locator(".monaco-editor .view-lines", has_text="12345").first.wait_for()
        self.assertFalse(loading.is_visible())
        self.assertTrue(submit.is_enabled())

    def test_blank_skips_editor_bundle(self):
        data = dict(solve, problem=dict(problem, type="blank"))
        self.p.route("**/api/problems/1001/solve*", lambda r: r.fulfill(json={"data": data}))
        self.visit("/problems/1001")
        self.p.locator(".blank-answer-editor").fill("42")
        self.assertFalse(any("monaco" in url.path for url in self.scripts))

    def test_discussion_retry(self):
        endpoint = "/api/problems/1001/discussions"
        bad.add(endpoint)
        self.visit("/problems/1001")
        p = self.p
        p.locator(".ptab", has_text="讨论").click()
        feed = p.locator(".discussion-feed")
        feed.get_by_text("讨论加载失败").wait_for()
        bad.remove(endpoint)
        feed.get_by_text("重试").click()
        feed.get_by_text("还没有讨论").wait_for()
        p.locator(".composer-collapsed").click()
        title = p.locator(".composer-title")
        content = p.locator(".discussion-composer textarea")
        title.fill("边界条件")
        content.fill("负数也要测试")
        bad.add(endpoint)
        post = p.get_by_text("发布讨论", exact=True)
        post.click()
        p.get_by_text("讨论发布失败，内容已保留，请重试").wait_for()
        self.assertEqual(title.input_value(), "边界条件")
        self.assertEqual(content.input_value(), "负数也要测试")
        self.assertEqual(p.get_by_text("讨论已发布").count(), 0)
        bad.remove(endpoint)
        item = dict(id="42", authorId="11", authorName="测试管理员",
                    title="边界条件", contentMarkdown="负数也要测试",
                    createdAt="2026-12-30T05:31:00Z", status="active",
                    upvoteCount=0, replyCount=0, myUpvoted=False)
        p.route("**" + endpoint, lambda r: r.fulfill(json={"data": item}))
        post.click()
        p.locator(".composer-collapsed").wait_for()
        feed.get_by_text("边界条件").wait_for()
        bad.add("/api/problems/1001/solution/adopt")
        feed.get_by_text("采纳为题解").click()
        p.get_by_text("采纳失败，请稍后重试").wait_for()
        self.assertEqual(feed.get_by_text("已采纳").count(), 0)
        bad.add("/api/discussions/42/upvote")
        feed.locator(".vote-btn").click()
        p.get_by_text("点赞操作失败，请重试").wait_for()

    def test_solution_failure_is_not_empty(self):
        endpoint = "/api/problems/1001/solution"
        bad.add(endpoint)
        self.visit("/problems/1001")
        p = self.p
        p.locator(".ptab", has_text="题解").click()
        p.get_by_text("题解加载失败").wait_for()
        self.assertEqual(p.get_by_text("撰写题解").count(), 0)
        bad.remove(endpoint)
        p.locator(".prob-section").get_by_text("重试").click()
        p.get_by_text("暂无题解").wait_for()

    def test_notification_read_confirmation(self):
        p = self.p
        item = dict(id=81, title="作业批改完成", type="grade", readAt=None)
        endpoint = "/api/notifications/81/read"
        bad.add(endpoint)

        def notifications(r):
            r.fulfill(json={"data": {"items": [item], "total": 1,
                                      "unreadCount": int(item["readAt"] is None)}})

        def read(r):
            if endpoint in bad:
                return r.fallback()
            item["readAt"] = "2026-12-30T06:00:00Z"
            r.fulfill(json={"data": True})

        p.route("**/api/notifications?*", notifications)
        p.route("**" + endpoint, read)
        self.visit("/notifications")
        row = p.locator(".notif-page .notif-item")
        row.click()
        p.get_by_text("标记已读失败，请重试").wait_for()
        self.assertEqual(row.locator(".unread-dot").count(), 1)
        self.assertEqual(p.locator(".bell-dot").inner_text(), "1")
        bad.remove(endpoint)
        row.click()
        row.locator(".unread-dot").wait_for(state="hidden")
        p.locator(".bell-dot").wait_for(state="hidden")
        row.wait_for()

    def test_favorites_failure_can_retry(self):
        bad.add("/api/favorites")
        self.visit("/favorites")
        p = self.p
        p.get_by_text("收藏加载失败").wait_for()
        bad.clear()
        p.get_by_text("重试", exact=True).click()
        p.get_by_text("暂无收藏").wait_for()

    def test_widths(self):
        self.visit("/problems", login=False)
        p = self.p
        p.locator(".pset").wait_for()
        for width in [
            360,
            390,
            760,
            761,
            768,
            820,
            980,
            1024,
            1080,
            1100,
            1180,
            1280,
            1366,
            1440,
        ]:
            with self.subTest(width=width):
                p.set_viewport_size({"width": width, "height": 844})
                p.wait_for_timeout(320)
                if width in (390, 768, 1440):
                    self.screenshot("bank" + str(width))
                if width in (390, 768):
                    self.assertTrue(p.locator(".bank-link").first.is_visible())
                self.assertTrue(
                    p.locator(".problem-table .diff").first.evaluate(
                        "e=>e.clientHeight < 36"
                    )
                )
                self.assertLessEqual(
                    p.evaluate("document.documentElement.scrollWidth"), width
                )
                self.assertTrue(
                    p.locator(".pset .scroll-x").first.evaluate(
                        "e=>e.scrollWidth <= e.clientWidth + 1"
                    )
                )
        self.assertNotIn(("GET", "/api/problems/my-progress"), calls)
        self.assertFalse(
            any(
                "monaco" in url.path
                or "CodeEditor" in url.path
                or "solvePage" in url.path
                for url in self.scripts
            )
        )

    def test_errors(self):
        bad.update(["/api/problems", "/api/problems/my-progress"])
        self.visit("/problems")
        self.assertNotIn("暂无题目", self.p.locator("body").inner_text())
        bad.clear()
        self.p.get_by_text("重试列表", exact=True).click()
        self.p.locator(".pset").get_by_text(
            problem["title"], exact=True
        ).first.wait_for(state="attached")
        self.p.get_by_text("重试进度", exact=True).click()
        self.p.locator(".ring").wait_for()

    def test_clear_pending_keyword(self):
        self.visit("/problems?type=program", login=False)
        p = self.p
        search = p.get_by_placeholder("搜索题目、标签")
        search.fill("pending")
        p.get_by_text("清空全部", exact=True).click()
        p.wait_for_timeout(450)
        self.assertEqual(search.input_value(), "")
        self.assertFalse(urlparse(p.url).query)

    def test_filter_race(self):
        self.visit("/problems?page=3", login=False)
        p = self.p
        pending = []

        def postpone(r):
            if "type=program" in r.request.url:
                pending.append(r)
            else:
                r.fulfill(json={"data": [dict(problem, title="后选的函数题")]})

        p.route("**/api/problems?*", postpone)
        with p.expect_request("**/api/problems?*type=program*"):
            p.get_by_role("button", name="编程题", exact=True).click()
        p.get_by_role("button", name="函数题", exact=True).click()
        p.get_by_text("后选的函数题", exact=True).first.wait_for(state="attached")
        self.assertTrue(pending)
        for r in pending:
            r.fulfill(json={"data": [dict(problem, title="先选的编程题")]})
        p.wait_for_timeout(200)
        self.assertNotIn("先选的编程题", p.locator("body").inner_text())
        self.assertIn("type=function", p.url)
        self.assertNotIn("page=3", p.url)

    def test_dialog_and_partial_export(self):
        p = self.p
        self.visit("/super/users")
        add = p.get_by_role("button", name="添加用户", exact=True)
        add.click()
        dialog = p.get_by_role("dialog")
        self.assertTrue(dialog.evaluate("e=>e.contains(document.activeElement)"))
        for key, selector in [
            ("Tab", "#new-user-1"),
            ("Shift+Tab", "#new-user-0"),
            ("Shift+Tab", 'button[aria-label="关闭"]'),
            ("Shift+Tab", "form button.btn-primary"),
            ("Tab", 'button[aria-label="关闭"]'),
        ]:
            p.keyboard.press(key)
            self.assertTrue(
                dialog.locator(selector).evaluate("e=>e===document.activeElement"),
                (key, selector),
            )
        p.keyboard.press("Escape")
        dialog.wait_for(state="hidden")
        self.assertTrue(add.evaluate("e=>e===document.activeElement"))
        p.set_viewport_size({"width": 390, "height": 844})
        p.wait_for_timeout(350)
        self.screenshot("users390")
        self.assertTrue(
            p.locator(".user-table").evaluate(
                "e=>e.scrollWidth<=e.parentElement.clientWidth+1"
            )
        )
        p.set_viewport_size({"width": 1280, "height": 844})
        downloads = []
        p.on("download", lambda d: downloads.append(d))

        def export_response(items, size):
            return lambda r: r.fulfill(json={"data": {"items": items, "total": size}})

        for size in [0, 1, 500, 501]:
            items = [
                dict(
                    user,
                    id=str(i),
                    username="user" + str(i),
                    role="teacher",
                    roles=["teacher", "admin"],
                )
                for i in range(min(size, 500))
            ]
            p.route("**/api/users?*", export_response(items, size))
            export = p.get_by_role("button", name="导出", exact=True)
            if not size:
                export.click()
                p.get_by_text("当前筛选范围没有可导出的用户").wait_for()
                self.assertFalse(downloads)
                continue
            with p.expect_download() as event:
                export.click()
                if size > 500:
                    self.assertIn("前 500 / 共 501 条", dialog.inner_text())
                    self.assertEqual(len(downloads), 2)
                    dialog.get_by_text("导出这部分").click()
            csv = event.value.path().read_text()
            self.assertIn("教师、管理员", csv)
            self.assertEqual(len(csv.splitlines()), len(items) + 1)

    def check_submission(self, mode):
        p = self.p
        details = "/api/submissions/S123"
        posted = []
        checks = []
        streams = []

        def respond(r):
            path = urlparse(r.request.url).path
            if path == "/api/problems/1001/solve":
                return r.fulfill(
                    json={
                        "data": dict(
                            solve, policy={"canSubmit": True, "usedSubmissions": 0}
                        )
                    }
                )
            if path == "/api/submissions" and r.request.method == "POST":
                posted.append(r.request.post_data_json["requestId"])
                if mode == "retry":
                    if len(posted) == 1:
                        return r.abort("timedout")
                    return r.fulfill(json={"data": api["/api/submissions"][0]})
                return r.fulfill(
                    status=202,
                    json={
                        "data": {
                            "targetId": "S123",
                            "judgeStatus": "queued",
                            "streamToken": "first" if mode != "legacy" else None,
                            "streamEndpoint": details + "/stream",
                        }
                    },
                )
            if path == details + "/stream-token":
                checks.append("token")
                return r.fulfill(status=503, json={})
            if path == details + "/stream":
                checks.append("stream")
                if mode == "normal":
                    streams.append(r)
                    return
                return r.fulfill(status=503, json={})
            if path == details:
                checks.append("detail")
                if mode == "denied":
                    return r.fulfill(status=403, json={})
                data = api["/api/submissions"][0]
                if mode == "pending" and checks.count("detail") == 1:
                    data = dict(data, verdict="PENDING", judgeStatus="running", score=0)
                if mode == "hidden":
                    data = dict(data, verdict="SUBMITTED", score=None)
                return r.fulfill(json={"data": data})
            return r.fallback()

        p.route("**/api/**", respond)
        self.visit("/problems/1001")
        p.locator(".monaco-editor").first.wait_for()
        p.locator(".monaco-editor .view-lines").first.click()
        p.keyboard.type("testinput")
        p.locator(".monaco-editor .view-lines").get_by_text(
            "testinput", exact=False
        ).first.wait_for()
        submit = p.get_by_role("button", name="提交", exact=True).last
        submit.click()
        if mode == "normal":
            p.locator(".submission-detail-loaded").wait_for()
            self.assertEqual(p.locator(".receipt-status").count(), 0)
            self.assertNotIn("已接收", p.locator("body").inner_text())
            frame = 'event: final' + chr(10) + 'data: {"verdict":"AC","score":100}' + chr(10) * 2
            streams.pop().fulfill(content_type="text/event-stream", body=frame)
        if mode == "retry":
            p.wait_for_timeout(500)
            self.assertEqual(len(posted), 1)
            self.assertTrue(posted[0])
            submit.click()
            p.locator(".submission-detail-loaded").get_by_text(
                "100", exact=True
            ).first.wait_for()
            self.assertEqual(posted, [posted[0], posted[0]])
            with p.expect_response(
                lambda r: (
                    r.request.method == "POST"
                    and urlparse(r.url).path == "/api/submissions"
                )
            ):
                submit.click()
            self.assertNotEqual(posted[2], posted[1])
            return
        if mode == "denied":
            p.get_by_text("当前无权查看这次提交", exact=False).wait_for(timeout=2000)
        else:
            p.locator(".submission-detail-loaded").get_by_text(
                "已提交，结果待公布" if mode == "hidden" else "100", exact=True
            ).first.wait_for(timeout=3000)
        self.assertEqual(len(posted), 1)
        self.assertEqual(checks[0], "token" if mode == "legacy" else "stream")
        self.assertEqual(
            checks.count("detail"), {"normal": 0, "pending": 2}.get(mode, 1)
        )

    def test_manual_retry(self):
        self.check_submission("retry")

    def test_pending_after_disconnect(self):
        self.check_submission("pending")

    def test_legacy_ticket_failure(self):
        self.check_submission("legacy")

    def test_hidden(self):
        self.check_submission("hidden")

    def test_denied(self):
        self.check_submission("denied")

    def test_final(self):
        self.check_submission("normal")

    def test_submission_batch(self):
        p = self.p
        p.set_viewport_size({"width": 390, "height": 844})
        requests = []
        rows = [
            dict(
                api["/api/submissions"][0],
                id="S" + str(i),
                judgeStatus="queued",
                verdict="PENDING",
                score=0,
            )
            for i in range(20)
        ]

        def respond(r):
            from urllib.parse import parse_qs

            query = parse_qs(urlparse(r.request.url).query)
            if "ids" in query:
                requests.append(query["ids"][0].split(","))
            r.fulfill(
                json={"data": rows, "page": {"total": 20, "pageNo": 1, "pageSize": 20}}
            )

        p.route("**/api/submissions?*", respond)
        self.visit("/submissions")
        p.locator(".sub-tr").first.wait_for()
        p.evaluate(
            "Object.defineProperty(document, 'hidden', { configurable:true, value:true }); document.dispatchEvent(new Event('visibilitychange'))"
        )
        p.wait_for_timeout(2200)
        self.assertFalse(requests)
        self.assertEqual(p.locator(".submission-score").first.inner_text(), "—")
        self.assertTrue(
            p.locator(".sub-table-scroller").evaluate(
                "e=>e.scrollWidth <= e.clientWidth+1"
            )
        )
        self.screenshot("submissions390")
        with p.expect_request("**/api/submissions?*ids=*"):
            p.evaluate(
                "delete document.hidden; document.dispatchEvent(new Event('visibilitychange'))"
            )
        p.wait_for_timeout(150)
        self.assertEqual(requests, [[row["id"] for row in rows]])

    def test_draft_flush_before_debounce(self):
        self.visit("/problems/1001")
        p = self.p
        p.locator(".monaco-editor .view-lines").first.click()
        p.keyboard.type("leaveEarly")
        p.get_by_text("保存中…", exact=True).wait_for()
        with p.expect_request("**/api/problems/1001/draft", timeout=1500) as event:
            p.evaluate("window.dispatchEvent(new Event('pagehide'))")
        body = event.value.post_data_json
        self.assertEqual(body["expectedUserId"], user["id"])
        self.assertIn("leaveEarly", body["code"])
        p.get_by_text("已同步", exact=True).wait_for()
        p.wait_for_timeout(2600)
        self.assertEqual(calls.count(("PATCH", "/api/problems/1001/draft")), 1)

    def test_draft_retry(self):
        self.visit("/problems/1001")
        p = self.p
        bad.add("/api/problems/1001/draft")
        p.locator(".monaco-editor .view-lines").first.click()
        p.keyboard.type("edited")
        p.get_by_text("未同步，重试", exact=True).click(timeout=6000)
        bad.clear()
        p.get_by_text("已同步", exact=True).wait_for(timeout=6000)
        self.assertEqual(calls.count(("PATCH", "/api/problems/1001/draft")), 2)
