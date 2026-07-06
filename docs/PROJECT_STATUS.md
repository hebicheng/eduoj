# EduOJ 项目 · 状态与推进计划

> 换 session 后先读本文件，掌握"现在到哪一步、下一步该做什么"。
> 每完成一件事 → 更新对应行的状态；每新增计划 → 追加一行。
> **状态标记**：✅ 已完成 · 🟡 进行中 · ⬜ 待做 · ⚪ 待定/未排期
> 最后更新：2026-07-03

---

## 0. 全局约束（不变）

- **原型优先、一比一还原**：先读 `web/oj-ui-design/*.html` 与已有代码，内容/图标/布局/视觉层级/交互五项对齐，只能优化不能简化。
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
| 04 | 课程模块 | v1.0 | ✅ |
| 05 | 用户与权限模块 | v1.0 | ✅ |
| 06 | 系统管理模块 | v1.0 | ✅ |

---

## 2. 基础设施（已就绪）

| 组件 | 状态 | 说明 |
|---|---|---|
| PostgreSQL 16 | ✅ 本机运行 | DB `eduoj`，用户 `eduoj/eduoj_dev` |
| Redis 7 | ✅ 本机运行 | JWT 吊销、会话管理 |
| Flyway 迁移 | ✅ V1(users) + V2(problems) | 含 role_templates、notifications 表 |
| 后端启动 | ✅ `mvn spring-boot:run` | 端口 8081，虚拟线程开启 |
| 前端启动 | ✅ `npm run dev` | 端口 5173，MSW + Vite 代理混合 |
| Vite 代理 | 🟡 `/api/auth`、`/api/problems`、`/api/submissions` | 其余全部 MSW mock |

---

## 3. 核心业务流程（按优先级）

### 流程 1：题目消费闭环 🔴 最高优先级

```
学生浏览题库 → 打开题目 → 写代码/填空 → 提交 → 判题 → 看到结果
```

**这是 OJ 最核心的价值链路，目前完全走 MSW，必须第一个跑通真实后端。**

| # | 环节 | 当前状态 | 缺口 |
|---|---|---|---|
| 1.1 | 题库列表 | 🟡 后端 `GET /api/problems` 已实现（ProblemController） | 前端仍走 MSW；加 Vite proxy 后切流 |
| 1.2 | 题目详情 | 🟡 后端 `GET /api/problems/{id}` 已实现 | 同上 |
| 1.3 | 做题页 | ✅ 前端 solvePage 已就绪（含 blank 变体） | — |
| 1.4 | 提交接口 | ✅ | `POST /api/submissions`：SubmissionController/Service/Entity/V3 迁移已完成 |
| 1.5 | 判题执行 | ✅ | go-judge v1.12 真实判题：C(gcc)/C++(g++)/Java/ Python → 编译 → 沙箱运行 → checker 比对 → AC/WA/CE/RE |
| 1.6 | 结果返回 | 🟡 | 提交列表/详情/代码查看 ✅；SSE 状态推送待 P2 |
| 1.7 | 切流 | ✅ | Vite proxy 已加 `/api/problems` + `/api/submissions`，MSW 对应 handler 已失效 |
| 1.8 | 前端验证 | ⬜ | 重启前端 dev server，浏览器走通完整链路 |

**下一步**：从 1.4 开始——写 `eduoj-module-submission` 的 Entity + Flyway 迁移 + Controller + Service，先打通最简单的 program 提交→入库→判题→返回结果链路。

---

### 流程 2：题目生产闭环

```
教师/管理员创建题目 → 配置测试数据/答案 → 发布 → 出现在题库
```

| # | 环节 | 当前状态 | 缺口 |
|---|---|---|---|
| 2.1 | 题目 CRUD | ✅ 后端 ProblemController 已实现 | 前端管理页还在走 MSW |
| 2.2 | 管理页 UI | 🟡 managePages.tsx 基础版 | blank 类型下缺少「参考答案+大小写敏感+去空白」编辑区 |
| 2.3 | 测试数据管理 | ⬜ | 上传/下载/版本管理（MinIO），前后端均无 |
| 2.4 | 发布校验 | 🟡 后端有 publish 接口 | 缺校验逻辑（blank 题无 answer 不能发布、program 题无测试数据不能发布） |
| 2.5 | 审批流 | ⬜ | 公开题库准入审批，前后端均无 |
| 2.6 | 切流 | ⬜ | problem CRUD 后端就绪后可切流 |

**下一步**：等流程 1 跑通后再做。优先做 2.2（前端 blank 编辑区，P0 小改动）、2.4（发布校验）。

---

### 流程 3：用户体系闭环

```
注册/登录 → 角色权限 → 个人中心 → 管理端用户管理
```

| # | 环节 | 当前状态 | 缺口 |
|---|---|---|---|
| 3.1 | 登录/登出 | ✅ `POST /api/auth/login`、`GET /api/auth/me` 真实后端 | — |
| 3.2 | JWT 鉴权 | ✅ JwtAuthFilter + TokenService | — |
| 3.3 | 个人中心 | ✅ 前端 profile 页 | 仍走 MSW（`GET /api/users/me` 等） |
| 3.4 | 用户管理 CRUD | ⬜ | `/api/users/*` 全部走 MSW，后端 UserController 未写 |
| 3.5 | 注册/激活/忘记密码 | ⬜ | 前后端均无 |
| 3.6 | 2FA | ⬜ | 前后端均无 |

**下一步**：等流程 1 跑通后做 3.4（用户管理 CRUD 后端），这是管理端的基础。

---

### 流程 4：比赛闭环

```
创建比赛 → 报名 → 参赛提交 → 榜单 → 结束/滚榜
```

**当前全部 MSW，后端 `eduoj-module-contest` 仅有空 pom.xml。**

**下一步**：流程 1、2 稳定后再启动。比赛模块依赖题目+提交+用户三个模块。

---

### 流程 5：教学闭环

```
建课 → 加学生 → 布置作业/考试 → 提交 → 批改/查重 → 成绩
```

**当前全部 MSW，后端 `eduoj-module-course` 仅有空 pom.xml。**

**下一步**：流程 1、2、3 稳定后启动。依赖比赛引擎（复用竞赛引擎）。

---

## 4. 后端模块就绪度

| 模块 | 代码 | DB 表 | API | 说明 |
|---|---|---|---|---|
| `eduoj-common` | ✅ | — | — | ApiResponse、ErrorCode、Role/Capability |
| `eduoj-app` | ✅ | — | — | 启动类、SecurityConfig、JwtAuthFilter |
| `eduoj-module-user` | 🟡 | ✅ V1 | 🟡 仅 auth | 缺 UserController（CRUD） |
| `eduoj-module-problem` | 🟡 | ✅ V2 | 🟡 CRUD 已实现 | 缺测试数据管理、发布校验、answer 列 |
| `eduoj-module-submission` | 🟡 | ✅ V3 | 🟡 submit/list/get/getCode 已实现 | 缺 SSE 推送、测试点明细、异步判题队列 |
| `eduoj-judge-adapter` | ✅ | — | ✅ go-judge 编译+运行+checker | 支持 C/C++/Java/Python + SPJ（checker/spj 由接口请求体传入，/mate.json 瘦身为纯 testcase 清单） |
| `eduoj-module-contest` | ⬜ | ⬜ | ⬜ | 空壳 |
| `eduoj-module-course` | ⬜ | ⬜ | ⬜ | 空壳 |
| `eduoj-module-system` | 🟡 | ⬜ | 🟡 空 API | 只有 SystemController 壳 |

---

## 5. 当前任务：流程 1 前端验证

### 刚完成

- **oj-judger 判题服务全面加固**（2026-07-03）：
  - 并发信号量 + health 计数器修复 + 请求体大小限制 + 上下文超时
  - Prometheus metrics 端点 (`GET /api/metrics`)
  - 后端主动 Poll 健康检查（拉模式，零耦合）
  - Seccomp 系统调用过滤默认启用
  - Java 侧 JudgerClient SSE 客户端 + 重试 + 断路器
  - 完整综合文档：[09-oj-judger-综合能力文档.md](./09-oj-judger-综合能力文档.md)
  - 部署文档：[10-oj-judger-部署文档.md](./10-oj-judger-部署文档.md)
  - 测试文档：[11-oj-judger-测试文档.md](./11-oj-judger-测试文档.md) (36 个 curl 用例)
- go-judge 镜像构建 + 部署（Dockerfile + docker run）
- `eduoj-judge-adapter` 完整实现：JudgeClient + JudgeService（编译→运行→checker）
- `SubmissionService` 集成真实判题：program 提交 → go-judge 编译运行 → 更新 verdict
- curl 验证：CE ✅ / WA ✅ / AC ✅（score=100, time=41ms, memory=24MB）
- 部署文档：`docs/07-判题机部署文档.md`

### 下一步

1. 重启前端 dev server，浏览器走通完整链路
2. 流程 2：管理页 blank 编辑区 + 发布校验

---

## 6. 使用约定（换 session 参照）

1. 开新会话 → 先读本文件 + `docs/01~06`。
2. 推进 = 按 §3 核心流程，一条流程从前到后完整跑通再做下一条。
3. 动前端：先看 `oj-ui-design/` 原型 + 现有 `features/xxx/*.tsx`；只能扩不能砍。
4. 动接口：`endpoints.ts` + handlers + Controller 三方同步。
5. 动数据模型：`domain.ts` + 后端 Entity + Flyway 迁移 三方同步。
6. 某模块后端就绪 → Vite proxy 加前缀 → MSW handler 删 → 验证通过后更新本文件。
7. 每完成一项 → 更新本文件对应行的状态标记与"最后更新"日期。
