# EduOJ 项目 · 状态与推进计划

> 换 session 后先读本文件，掌握"现在到哪一步、下一步该做什么"。
> 每完成一件事 → 更新对应行的状态；每新增计划 → 追加一行。
> **状态标记**：✅ 已完成 · 🟡 进行中 · ⬜ 待做 · ⚪ 待定/未排期
> 最后更新：2026-08-05
> **修复计划入口**：docs/18《比赛课程模块修复计划》（批次 1-6 ✅，批次 7 前端 ⬜，批次 8 清理文档 ⬜）；docs/19《修复执行审查复核》（P0-1/P0-2/P1-1/P1-2/P1-3 已修复，2026-08-05）。

---

## 0. 全局约束（不变）

- **原型优先、一比一还原**：先读 `web/oj-ui-design/*.html` 与已有代码，内容/图标/布局/视觉层级/交互五项对齐，只能优化不能简化。无原型的页面按项目设计语言（indigo 品牌色、Lucide 图标、无 emoji、绿仅用于 AC）自行设计。
- **Mock 走真实 API**：MSW 拦截 `/api/**`，前端一律 `fetch('/api/...')`，鉴权走 token，不传 user 参数。
- **MSW + 真实后端混合联调**：Vite 只代理已接入真实后端的精确前缀；某模块后端就绪后，加代理前缀、删对应 MSW handler。
- **需求文档为准**：任何行为改动同步 `docs/01~06`。
- **推进方式**：按核心业务流程推进，每条流程从前端→API→后端→数据库完整跑通（真实后端），不在 MSW 上停留。

---

## 1. 需求文档

| # | 文档 | 版本 | 状态 |
|---|---|---|---|
| 00A | 技术栈与工程结构 | v1.0 | ✅ |
| 00B | 接口总约定 | v1.0 | ✅ |
| 01 | 题目模块 | v1.2 | ✅ （已加 blank 填空题） |
| 02 | 提交与判题模块 | v1.0 | ✅ （待 blank 联动小改） |
| 03 | 比赛模块 | v1.0 | ✅ |
| 04 | 课程模块 | **v2.0** | ✅ **方案定稿（07-19），待实现** |
| 05 | 用户与权限模块 | v1.0 | ✅ |
| 06 | 系统管理模块 | v1.0 | ✅ |

补充设计文档（均已定稿）：`13-全站提交中心`、`14-题目标识与上下文题目设计`、`15-题目统计与个人统计设计`。

---

## 2. 基础设施（已就绪）

| 组件 | 状态 | 说明 |
|---|---|---|
| PostgreSQL 16 | ✅ 本机运行 | DB `eduoj`，用户 `eduoj/eduoj_dev` |
| Redis 7 | ✅ 本机运行 | JWT 吊销、会话管理 |
| RabbitMQ | ✅ 本机运行 | 判题优先级队列、领域事件 |
| MinIO | 🟡 未接入 | 测试数据当前落本地盘 `server/data/testcase/`；MinIO 接入排期 P1 |
| Flyway 迁移 | ✅ | `R__platform_schema.sql`(20 表) + V1(users) + V20-V25 增量 + V24(考试会话) |
| 后端启动 | ✅ `mvn spring-boot:run` | 端口 8081，虚拟线程开启 |
| 前端启动 | ✅ `npm run dev` | 端口 5173，MSW + Vite 代理混合 |
| **git 版本控制** | ✅ **2026-08-02 重建** | 三端合并为单仓库基线（见 §6）；原内层历史备份 `~/workspace/OJ-git-history-backup-20260802/` |

---

## 3. 核心业务流程（按优先级）

### 流程 1：题目消费闭环 ✅ 已全部走通（真实后端）

```
学生浏览题库 → 打开题目 → 写代码/填空 → 提交 → 判题 → 看到结果
```

- 题库列表/详情/solve envelope（含 prev/next 导航）✅
- 做题页（program/function/blank）✅
- 提交 → MQ → JudgeWorker → oj-judger → SSE 逐帧回推 → 终态 ✅
- 切流：Vite proxy 已覆盖 `/api/problems` `/api/submissions` ✅

### 流程 2：题目生产闭环 🟡（剩 2.3 测试数据版本管理 + 2.5 审批前端细节）

```
教师/管理员创建题目 → 配置测试数据/答案 → 发布 → 出现在题库
```

| # | 环节 | 状态 | 缺口 |
|---|---|---|---|
| 2.1 | 题目 CRUD / draft / 发布 / retire | ✅ | — |
| 2.2 | 发布校验（blank 无答案 / program 无测试数据不可发布） | ✅ | — |
| 2.3 | 测试数据管理 | 🟡 | 上传/绑定已可用（本地盘）；MinIO 版本管理 P1 |
| 2.4 | 审批流 review（pass/reject） | ✅ 后端 | 管理端审批 UI 细节待验 |
| 2.5 | 重判（单提交/单题全量 + preview） | ✅ | — |

### 流程 3：用户体系闭环 🟡（3.4/3.5/3.6 未做）

| # | 环节 | 状态 | 缺口 |
|---|---|---|---|
| 3.1 | 登录/登出/me | ✅ 真实后端 | — |
| 3.2 | JWT 鉴权 + 角色能力码 | ✅ | — |
| 3.3 | 个人中心 | ✅ | stats/heatmap/topic-mastery/recent-problems 已接真实后端（docs/15 阶段 1~3 完成） |
| 3.4 | 用户管理 CRUD + UI | ✅ **2026-08-02** | 后端 7 接口（列表分页/筛选/创建/更新/禁用/批量导入/角色/重置密码）；前端按原型 admin-users.html 还原（搜索/角色Tab计数/状态筛选/分页/编辑抽屉/添加表单/CSV导入/导出/权限矩阵） |
| 3.5 | 注册/激活/忘记密码 | ⬜ | 前后端均无 |
| 3.6 | 2FA | ⬜ | 前后端均无 |

### 流程 4：比赛闭环 ✅ 已全部走通（含考试模式）

```
创建比赛 → 报名/进入 → 参赛提交 → 权威榜单 → 封榜/解封 → 结束/滚榜/终榜/Rating
```

- 建赛/配题/发布/preflight/密码赛/私有赛 ✅
- 比赛上下文提交、`Pxxxx` 题号解析 ✅
- 权威榜单 ACM/IOI + SSE `standings_updated` + 8s 轮询回退 ✅
- 封榜/解封/自动封榜（15s 调度）/运维审计 ✅
- 公告/答疑升级公告/CSV 导出 ✅
- **滚榜 reveal：未实现（暂缓）**（docs/18 T14 用户拍板本期不做；pend 格 + 冻结快照已落地，为未来滚榜保留数据源；终榜 finalize + Rating 已可用）✅
- 虚拟赛（独立虚拟榜/不计 Rating）✅
- **考试模式：exam-sessions/heartbeat/events/hand-in/监考台 ✅（07-19 闭环）；考试定时自动交卷（P1-4）+ 会话并发幂等（P1-5）✅（08-05）**
- 范围收敛（已确认不做）：协管员、课程范围 Rating、滚榜观众端增强

### 流程 5：教学闭环 🟡（课程模块后端已实现，前端批次 7 收尾中）

```
建课 → 加学生 → 布置作业/考试 → 提交 → 批改/查重 → 成绩
```

- **docs/04 课程模块 v2.0（07-19 定稿）**：课程壳 + 作业/考试复用活动引擎
- 后端 `eduoj-module-course` ✅ **已实现**（19 文件：课程/成员/作业考试 CRUD + 活动复用 Facade + 上下文 handler + 课程活动访问门禁 docs/18 T15/T16），DB 表 courses/course_members/assignments/course_announcements
- 前端 courses/homeworks/exam 已接真实后端（阶段 4 切流 ✅）；**批次 7 前端修复（"我的"筛选/ErrorBoundary/http 超时/demo 页清理等 10 项 P1）⬜ 待做**
- **实施策略（2026-08-02 定）**：壳层复用比赛引擎（考试模式已实现），**不做活动引擎物理抽取**（留作长期演进），避免大重构风险

---

## 4. 后端模块就绪度

| 模块 | 代码 | DB 表 | API | 说明 |
|---|---|---|---|---|
| `eduoj-common` | ✅ | — | — | ApiResponse、ErrorCode、Capability、ContextResolver 接口 |
| `eduoj-app` | ✅ | — | — | 启动类、SecurityConfig、JwtAuthFilter、DevDataInitializer |
| `eduoj-module-user` | ✅ | ✅ users/role_templates/notifications | ✅ auth + stats + **用户管理 CRUD** | UserController 6 接口（2026-08-02）；注册/激活/2FA 未做 |
| `eduoj-module-problem` | ✅ | ✅ problems/testcase/context_problems/drafts/solutions/discussions/comments/votes/reports | ✅ 全量 | CRUD/发布/审批/SPJ/测试数据/solve envelope/重判/草稿/讨论区 Phase1 |
| `eduoj-module-submission` | ✅ | ✅ submissions/testcase_results/judge_tasks | ✅ submit/run/rejudge/list | SSE + MQ 异步判题 + JudgeTaskScanner 兜底 |
| `eduoj-judge-adapter` | ✅ | — | ✅ go-judge 编译+运行+checker | JudgerClient(SSE)+健康轮询 |
| `eduoj-module-contest` | ✅ | ✅ 20+ 表 | ✅ ~50 接口 | 核心链路+考试模式+Rating 全通；批次 1-6 修复 ✅ |
| `eduoj-module-course` | ✅ **2026-08-05** | ✅ courses/course_members/assignments/course_announcements | ✅ 课程/作业考试接口 | 壳层复用活动引擎（Facade）；门禁/成绩发布已实现（docs/18 T15/T16）；前端批次 7 待收尾 |
| `eduoj-module-system` | 🟡 | ⬜ | 🟡 空 API | 仅 /config(硬编码) + /health |
| `eduoj-infra` | 🟡 | — | — | 空 pom，适配层未建 |

---

## 5. 当前任务与下一步（2026-08-02 起执行《EduOJ-现状盘点与下一步规划报告》）

### 阶段 0：工程基线 🔴（已完成 ✅ 2026-08-02）

- [x] 0.1 **git 单仓库基线**：server/web/judger 三内嵌仓库扁平化合并（553 文件），原历史备份 `~/workspace/OJ-git-history-backup-20260802/`
- [x] 0.2 文档同步：本文档已更新至 2026-08-02 现状
- [x] 0.3 测试基座：SmokeTest（上下文冒烟）已跑通；**顺带修复 AmqpConfig 注入歧义 bug**（Queue/DirectExchange 多 bean 无 @Qualifier，重启即炸）；完整比赛回归用例（docs/04 §14.4）待课程接入前补
- [x] 0.4 启动一键化：`scripts/dev-env.sh`（status/up/backend/frontend）

### 阶段 1：已走通业务做实 🟡

按 docs/12 §4 执行顺序（现成路线图）：

| 批次 | 内容 | 状态 |
|---|---|---|
| 1-A | 题库分页 + 随机一题（服务端分页 ✅ 已存在；`/problems/random?mode=unsolved` ✅ 已实现：优先未 AC，全 AC 回退全量；前端随机按钮已接后端接口） | ✅ 2026-08-02 |
| 1-B | 个人统计接口族（`/api/users/me/stats` `activity-heatmap` `topic-mastery` `recent-problems` `recommended-problems` `submission-activity` 均已实现并接真数据；聚合表 user_problem_state/user_daily_activity 首版直接扫 submissions，P1 再物化） | ✅ 已存在（文档滞后） |
| 1-C | 前端回填（Dashboard/Profile/题库页：写死数据已全部替换为真实接口） | ✅ 已存在（文档滞后） |
| 1-D | 用户模块补全（UserController CRUD + 批量导入 + 角色分配；前端 SuperUsersPage 已切流 MSW→真实后端） | ✅ 2026-08-02 |
| 1-D | 用户模块补全（UserController CRUD、注册/激活/忘记密码、个人中心接真数据） | ⬜ |
| 1-E | 系统模块（审计查询/站点配置/备份接口） | ⬜ |
| 1-F | 提交中心收尾（`/api/submissions/all`、KPI 真统计） | ⬜ |

### 阶段 2：课程教学闭环 🟡（docs/04 v2.0，壳层复用策略）

2-A 课程领域与加入 → 2-B 作业壳 → 2-C 考试壳（复用比赛考试模式）→ 2-D 教学统计导出 → 2-E 教师端 UI 改造

### 阶段 3：差异化增强（标签词库 / 题解 Phase2 / 查重 JPlag / subtask / 考试暗色监考页）

### 阶段 4：生产化（业务端部署 / 备份 / 监控告警 / 压测）

### 阶段 5：AI 能力（P2/P3，业务稳定后再做）

---

## 6. 版本控制约定（2026-08-02 起生效）

1. **单仓库**：`~/workspace/OJ-New` 是唯一 git 仓库（根 .git），server/web/judger 为普通目录。
2. **提交规范**：每完成一项功能一个 commit；message 描述做了什么 + 关键决策。
3. **禁止**：把 `node_modules/`、`target/`、judger 二进制（`oj-judger`/`go-judge`）、`.DS_Store`、本地测试数据（`server/data/`）提交入库（.gitignore 已配置）。
4. 原三内嵌仓库历史（2026-08-02 前）：备份在 `~/workspace/OJ-git-history-backup-20260802/{server,web,judger}.git`，如需查旧历史可 `git -C <备份目录> log`。

---

## 7. 后端启动方式（2026-08-02 踩坑固化，必须照做）

```bash
cd ~/workspace/OJ-New/server

# ① 改动任何模块源码后，先 install 更新本地仓库（spring-boot:run 从 ~/.m2 解析兄弟模块 jar，
#    不 install 会导致"改了源码接口 404 / 定时任务跑旧 SQL"）
mvn -q install -DskipTests

# ② 启动（eduoj-app 模块；必须用 jvmArguments 显式指定端口，
#    否则在 WorkBuddy 沙箱环境下 server.port 会被覆盖为随机端口）
cd eduoj-app && mvn spring-boot:run -Dspring-boot.run.jvmArguments="-Dserver.port=8081"
```

- 曾踩坑：不 install 直接跑 → 新写接口 404（UserController）、定时任务查已删列（require_registration）报错，均为 ~/.m2 旧 jar 滞后所致。
- 沙箱网络：本机 curl 会走 HTTP 代理(127.0.0.1:60644)导致 localhost 502，验证接口用 `python3 -c`（urllib 禁代理）或 `--noproxy`。

---

## 最近进展

- 2026-08-05 **18 号修复计划批次 1-6 完成 + 审查复核（19 号）**：P0-1（课程榜单更新回归，T16 引入）P0-2（匿名端点漏门禁）P1-1（管理端点 origin 隔离）P1-2（solve 提交门控）P1-3（一血落库）已修复；批次 7 前端、批次 8 文档清理待做
- 2026-08-02 **1-D 完成**：UserController 6 接口（列表/创建/更新/禁用/批量导入/角色），9 项验证通过；前端 SuperUsersPage 切流真实后端；全量 install 固化
- 2026-08-02 阶段 0 完成 + 1-A 完成：git 单仓库重建、SmokeTest 基座（顺带修复 AmqpConfig 注入歧义）、dev-env.sh、随机一题 unsolved 增强
- 2026-08-05 **比赛/课程全列表分页+搜索统一完成**：课程 4 页（我的/浏览/教师/超管）+ 比赛用户端/管理端 + 题目管理端；后端服务端分页（items/total/counts）+ 课程搜索候选接口（/api/courses/suggest 实时下拉）；前端公共 SearchBox（实时候选）+ Pagination 组件。**已知遗留**：`npm run build` 的 `tsc -b` 严格模式暴露判题流 hooks（useRunConsole/useSubmissionStreaming）与 listPage 的既有类型债（RunResult/Submission/FinalEvent 部分字段已补），建议独立排期清理
- 2026-07-19 课程模块需求 v2.0 定稿（教学容器 + 作业/考试复用活动引擎方案）
- 2026-07-13 竞赛滚榜 reveal + 私有赛收敛；比赛考试模式联调
- 2026-07-11 文档 13/14/15 定稿（提交中心/题目标识/统计设计）
- 2026-07-10 题目模块：草稿保存、讨论区 Phase1
- 2026-07-08 题目模块：solve envelope、重判、提交中心、安全加固
- 2026-07-03 oj-judger 判题服务加固 + 部署文档（新 07 替代旧 07）
