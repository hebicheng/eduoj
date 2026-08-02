# EduOJ Prototype — build spec (READ FIRST)

Self-contained static HTML prototype of a campus Online Judge. All pages share
`assets/oj.css` + `assets/oj.js`. Match the existing reference page
`problems.html` EXACTLY for shell, spacing, and component usage.

## Hard rules
- **NO emoji anywhere.** Use Lucide icons only: `<i data-lucide="name"></i>`.
- Use the design-system classes in `oj.css`. Do not invent new color values;
  use CSS variables (`var(--brand)`, `var(--ac)`, etc.) if you must add CSS.
- Brand color is **indigo** (`--brand`). **Green (`--ac`) is reserved for AC / pass / success only** — never as a primary button or decoration.
- Realistic, dense, believable Chinese content (course = 数据结构, names, real-looking stats). No "Lorem ipsum", no placeholder "示例文字".
- Tabular numbers for all stats/data (`.tabnum` or `.mono`).
- Each page must be visually complete and polished, not a skeleton.

## Standard `<head>` (copy verbatim, change only <title>)
```html
<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>PAGE TITLE · EduOJ</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="assets/oj.css">
</head>
```
Before `</body>` (charts only on pages that need them):
```html
<script src="https://unpkg.com/lucide@latest"></script>
<!-- include next line ONLY if the page has charts -->
<script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js"></script>
<script src="assets/oj.js"></script>
<script>/* page-specific JS here, call window.ojIcons() after DOM injection */</script>
```

## App shell (sidebar + topbar). Copy this sidebar into every "app" page.
Set `.active` on the current page's nav-item. Student pages show the student
nav; teacher pages add the teacher group. (Exam page and the in-problem solving
page are full-bleed — no sidebar.)

```html
<div class="app">
  <aside class="sidebar">
    <div class="brand"><span class="mark"><i data-lucide="braces"></i></span><span class="name">Edu<span>OJ</span></span></div>
    <nav class="nav-group">
      <div class="lbl">学习</div>
      <a class="nav-item" href="index.html"><i data-lucide="layout-dashboard"></i>工作台</a>
      <a class="nav-item" href="problems.html"><i data-lucide="list-checks"></i>题库</a>
      <a class="nav-item" href="contests.html"><i data-lucide="trophy"></i>比赛</a>
      <a class="nav-item" href="homework.html"><i data-lucide="notebook-pen"></i>作业<span class="tag-num">2</span></a>
      <a class="nav-item" href="course.html"><i data-lucide="graduation-cap"></i>我的课程</a>
      <a class="nav-item" href="ranking.html"><i data-lucide="bar-chart-3"></i>排行榜</a>
      <a class="nav-item" href="profile.html"><i data-lucide="user-round"></i>个人主页</a>
    </nav>
    <nav class="nav-group">
      <div class="lbl">教师</div>
      <a class="nav-item" href="teacher.html"><i data-lucide="gauge"></i>教学看板</a>
      <a class="nav-item" href="teacher-problem.html"><i data-lucide="file-pen-line"></i>题目管理</a>
      <a class="nav-item" href="teacher-homework.html"><i data-lucide="clipboard-check"></i>作业与批改</a>
    </nav>
    <div class="foot">
      <div class="user-mini">
        <span class="avatar sm">陈</span>
        <span class="meta"><b>陈思远</b><small>计算机2301 · 学生</small></span>
        <i data-lucide="chevrons-up-down"></i>
      </div>
    </div>
  </aside>
  <div class="main">
    <header class="topbar">
      <div class="crumb"><span>题库</span></div>
      <h1>页面标题</h1>
      <div class="sp"></div>
      <div class="searchbox"><i data-lucide="search"></i><input placeholder="搜索题目、比赛、用户"><span class="kbd">⌘K</span></div>
      <button class="btn btn-icon btn-ghost"><i data-lucide="bell"></i></button>
    </header>
    <main class="content narrow">
      <!-- PAGE CONTENT -->
    </main>
  </div>
</div>
```

## Page roster + relative links (keep filenames exact)
- index.html — 学生工作台 dashboard
- problems.html — 题库列表 (reference; already built)
- contests.html — 比赛列表
- contest.html — 比赛详情 + 实时榜单
- homework.html — 作业列表 + 详情
- course.html — 课程主页
- ranking.html — 排行榜 / Rating
- profile.html — 个人主页 (做题热力图 + rating 曲线)
- teacher.html — 教学看板 (学情分析图表)
- teacher-problem.html — 出题 / 题目编辑 (含测试点、SPJ、知识点)
- teacher-homework.html — 布置作业 / 批改 / 代码查重
- admin-dashboard.html — 管理员/超管工作台 (KPI + 动态 + 评测机)
- admin-users.html — 用户管理 (角色筛选 + 权限矩阵 + 批量导入)
- admin-system.html — 系统设置 (超管专属: 站点/注册/安全/审计/备份)
- exam.html — 考试受控模式 (full-bleed, no sidebar)
- login.html — 登录 (full-bleed, 四角色选择)
- problem.html — 做题页 (full-bleed)

## Role system (RBAC)
Five roles, strictly hierarchical (higher inherits all lower permissions):
1. **超级管理员 (super)** — 站点配置、任命管理员、审计日志、数据库备份、评测机集群。Badge `.badge.super` (gold gradient). Use `shield-check` icon.
2. **管理员 (admin)** — 全局题目/比赛/课程管理、管理教师与学生、全局学情。不可改系统配置、不可任命管理员。Badge `.badge.admin` (indigo). Use `shield` icon.
3. **教师 (teacher)** — 自建题目、所授课程作业/考试、本班学情、代码查重。Badge `.badge.teacher` (blue). Use `graduation-cap`.
4. **助教 (ta)** — 查看本班提交、协助批改（教师授权范围）。Badge `.badge.ta` (green).
5. **学生 (student)** — 刷题、提交、参加比赛/作业/考试。Badge `.badge.student` (gray).

**Sidebar convention:** every page's sidebar ends with a "切换角色" nav-group linking to index.html / teacher.html / admin-dashboard.html / admin-system.html so the prototype is navigable across roles. Admin pages use a distinct sidebar (管理 + 系统 groups) and set the admin/super user-mini identity.

**Login routing:** login.html shows 4 role cards; clicking 登录 routes student→index, teacher→teacher, admin→admin-dashboard, super→admin-system.

## Verdict colors (use these classes)
AC `.badge.ac` / `.st-ac`; WA `.badge.wa`; TLE `.badge.tle`; difficulty `.diff.easy|mid|hard`.

## Lucide icon names you'll likely use
layout-dashboard, list-checks, trophy, notebook-pen, graduation-cap, bar-chart-3,
user-round, gauge, file-pen-line, clipboard-check, search, bell, check, check-circle-2,
x, clock, flame, calendar, users, timer, lock, shield-alert, eye, eye-off, play,
upload, chevron-right, chevron-left, chevrons-up-down, filter, plus, settings,
trending-up, award, target, book-open, code, copy, scan-line, alert-triangle,
circle-check, circle, medal, zap, history, send, maximize-2.
