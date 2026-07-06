# EduOJ · oj-judger 部署文档

| | |
|---|---|
| 版本 | v1.0 |
| 日期 | 2026-07-03 |
| 说明 | oj-judger 独立判题服务的完整部署指南。涵盖裸机编译、Docker 镜像构建、容器运行、Nginx 反代、Prometheus 监控接入、运维排障 |
| 关联文档 | [08-判题服务设计文档](./08-判题服务设计文档.md)、[09-oj-judger-综合能力文档](./09-oj-judger-综合能力文档.md) |
| 替代 | 本文档替代 [07-判题机部署文档](./07-判题机部署文档.md)（旧 go-judge 直连方式） |

---

## 1. 架构概览

```
┌─────────────────────────────────────────────────────────────┐
│  服务器 (Linux, cgroup v2)                                   │
│                                                              │
│  ┌──────────────────────────────────┐                        │
│  │  oj-judger (:5090)               │  ← 独立 Go 服务        │
│  │  ├── Gin HTTP Server             │                        │
│  │  ├── Semaphore (并发控制)         │                        │
│  │  ├── Compiler Registry (5 语言)   │                        │
│  │  ├── Judge Runner                │                        │
│  │  └── go-judge Worker Pool (内嵌)  │  ← 沙箱容器池          │
│  │       ├── Cgroup/Namespace 隔离   │                        │
│  │       ├── Seccomp 过滤            │                        │
│  │       └── Compiler Toolchain      │                        │
│  └──────────────────────────────────┘                        │
│       │                                                      │
│       ├── /judge-testcase/  测试用例持久化目录                     │
│       └── /judge-tmp/   判题临时目录 (自动清理)                │
└─────────────────────────────────────────────────────────────┘
         ▲
         │  HTTP (Bearer Token 鉴权)
         ▼
┌─────────────────┐
│  OJ Backend     │
│  (Spring Boot)  │
└─────────────────┘
```

**零耦合设计**：oj-judger 不知道 OJ Backend 的存在。Backend 通过配置 `judger-endpoint` 连接，通过 Poll `/api/health` 感知 judger 状态。

---

## 2. 环境要求

### 2.1 操作系统

| 要求 | 说明 |
|------|------|
| **Linux** | Ubuntu 22.04+ / Debian 12+ / Rocky 9+ |
| **内核版本** | ≥ 5.7（推荐 ≥ 5.19，cgroup v2 memory.peak 支持更好） |
| **Cgroup** | cgroup v2，挂载于 `/sys/fs/cgroup`（systemd 默认） |
| **权限** | 容器需 `--privileged` 或等效 cgroup 写权限 |

> ⚠️ **macOS/Windows 不可用于生产**。沙箱隔离依赖 Linux cgroup/namespace，非 Linux 环境为降级模式（parallelism 强制 = 1，无资源隔离）。

### 2.2 软件依赖

| 软件 | 版本 | 用途 |
|------|------|------|
| Docker | 29.x+ | 容器运行 |
| Go | 1.25+ | 编译 oj-judger |
| gcc/g++ | 任意 | C/C++ 编译 |
| OpenJDK | 21 | Java 编译+运行 |
| Python | 3.x | Python 解释执行 |
| Go (容器内) | 1.21+ | Go 编译+运行 |

### 2.3 目录规划

| 路径 | 用途 | 持久化 |
|------|------|:--:|
| `/judge-testcase/` | 测试用例存储（按 tcId 隔离） | ✅ 必须 |
| `/judge-tmp/` | 判题临时文件（每次判完自动清理） | ❌ 可重建 |

### 2.4 端口

| 端口 | 用途 |
|------|------|
| `5090` | oj-judger HTTP API |
| `5050` | (旧) go-judge 直连，oj-judger 内嵌模式不需要 |

---

## 3. 编译

### 3.1 获取源码

```bash
git clone <repo-url> /opt/eduoj-judger
cd /opt/eduoj-judger
```

### 3.2 编译（生产）

```bash
# 开启 seccomp 支持（推荐）
CGO_ENABLED=0 go build -tags seccomp -ldflags="-s -w" -o oj-judger ./cmd/oj-judger
```

| 编译选项 | 说明 |
|----------|------|
| `-tags seccomp` | 启用 Seccomp 系统调用过滤（**强烈推荐**） |
| `-ldflags="-s -w"` | 去除调试信息，减小二进制体积 |
| `CGO_ENABLED=0` | 静态链接，无 glibc 依赖 |

### 3.3 验证编译产物

```bash
./oj-judger -help
# 输出所有支持的参数
```

---

## 4. 配置

### 4.1 全部参数

所有参数支持命令行 `-flag` 和环境变量 `JUDGER_XXX`：

| 参数 | 环境变量 | 默认值 | 推荐生产值 |
|------|---------|--------|-----------|
| `-http-addr` | `JUDGER_HTTP_ADDR` | `:5090` | `:5090` |
| `-judge-testcase-dir` | `JUDGER_TESTCASE_DIR` | `/judge-testcase` | `/data/judge-testcase` |
| `-judge-tmp-dir` | `JUDGER_TMP_DIR` | `/judge-tmp` | `/data/judge-tmp` (建议 tmpfs) |
| `-parallelism` | `JUDGER_PARALLELISM` | CPU 核数 | 4~16（按题目并发需求） |
| `-auth-token` | `JUDGER_AUTH_TOKEN` | 空=不鉴权 | **必须设置**，≥ 32 字符随机串 |
| `-mount-conf` | `JUDGER_MOUNT_CONF` | `mount.yaml` | `mount.yaml` |
| `-tmp-fs-param` | `JUDGER_TMP_FS_PARAM` | `size=128m,nr_inodes=4k` | 按需调整 size |
| `-seccomp-conf` | `JUDGER_SECCOMP_CONF` | `seccomp.yaml` | `seccomp.yaml` |
| `-enable-clone3` | `JUDGER_ENABLE_CLONE3` | `false` | 默认关闭；仅压测确认稳定后开启 |
| `-release` | `JUDGER_RELEASE` | false | **`true`** |
| `-go-judge-addr` | `JUDGER_GO_JUDGE_ADDR` | 空=内嵌 | 留空（内嵌模式） |

### 4.2 生产配置最佳实践

```bash
export JUDGER_AUTH_TOKEN=$(openssl rand -hex 32)  # 生成随机 token
export JUDGER_RELEASE=true
export JUDGER_TESTCASE_DIR=/data/judge-testcase
export JUDGER_TMP_DIR=/data/judge-tmp
export JUDGER_PARALLELISM=8
export JUDGER_ENABLE_CLONE3=false
```

`JUDGER_ENABLE_CLONE3=true` 会启用 cgroup v2 的 `clone3(CLONE_INTO_CGROUP)` 快路径。该路径理论上更快，但对宿主机内核、Docker 权限和 cgroup 配置更敏感。生产首版建议保持默认 `false`，先保证编译产物 copy-out 和多语言判题稳定。

### 4.3 配置文件

确保以下文件在 oj-judger 工作目录下：

```
/opt/eduoj-judger/
├── oj-judger           # 二进制
├── mount.yaml          # 沙箱文件系统挂载配置（go-judge 默认即可）
└── seccomp.yaml        # Seccomp 系统调用过滤规则
```

`mount.yaml` 和 `seccomp.yaml` 使用项目自带的默认版本即可。

---

## 5. Docker 部署

### 5.1 Dockerfile

项目 `judger/Dockerfile` 已包含完整的多阶段构建配置。

### 5.2 构建镜像

```bash
cd judger
docker build -t eduoj/judger:v1.1 .
```
mac构建
```shell
docker buildx build \
  --platform linux/amd64 \
  -t eduoj/judger:v1.1 \
  --load \
  .
  
docker save eduoj/judger:v1.1 | gzip | ssh ss "gunzip | docker load"
```

### 5.3 运行容器

```bash
# 生成 token
JUDGER_TOKEN=$(openssl rand -hex 32)
echo "JUDGER_TOKEN: $JUDGER_TOKEN"  # 记录下来，Backend 需要

# 启动
docker run -d \
  --name oj-judger \
  --privileged \
  --shm-size=256m \
  -p 5090:5090 \
  -v /data/judge-testcase:/judge-testcase \
  -v /data/judge-tmp:/judge-tmp \
  -e JUDGER_AUTH_TOKEN="$JUDGER_TOKEN" \
  -e JUDGER_PARALLELISM=2 \
  -e JUDGER_RELEASE=true \
  -e JUDGER_ENABLE_CLONE3=false \
  --restart=unless-stopped \
  eduoj/judger:v1.3
  
  
    sudo -E env \
    JUDGER_AUTH_TOKEN="<your-token>" \
    JUDGER_RELEASE=true \
    JUDGER_TESTCASE_DIR=/judge-testcase \
    JUDGER_TMP_DIR=/judge-tmp \
    JUDGER_MOUNT_CONF=/etc/oj-judger/mount.yaml \
    JUDGER_SECCOMP_CONF=/etc/oj-judger/seccomp.yaml \
    JUDGER_PARALLELISM=2 \
    JUDGER_ENABLE_CLONE3=false \
    /opt/eduoj-judger/oj-judger -http-addr=:5090
  
  
docker run -d \
  --name oj-judger \
  --privileged \
  --shm-size=256m \
  -p 5090:5090 \
  -v /data/judge-testcase:/judge-testcase \
  --tmpfs /judge-tmp:rw,size=2g \
  -e JUDGER_AUTH_TOKEN="你的新token" \
  -e JUDGER_PARALLELISM=2 \
  -e JUDGER_RELEASE=true \
  -e JUDGER_ENABLE_CLONE3=false \
  --restart=unless-stopped \
  eduoj/judger:fix-20260703
```

| Docker 参数 | 说明 |
|-------------|------|
| `--privileged` | **必需**：cgroup/namespace 沙箱隔离需要 |
| `--shm-size=256m` | 共享内存大小，go-judge 文件存储用 |
| `-p 5090:5090` | HTTP API 端口映射 |
| `-v /data/judge-testcase:/judge-testcase` | 测试用例持久化 |
| `-v /data/judge-tmp:/judge-tmp` | 判题临时文件（建议 tmpfs） |
| `--restart=unless-stopped` | 自动重启 |

### 5.4 使用 tmpfs 加速临时目录

```bash
docker run -d \
  --name oj-judger \
  --privileged \
  --shm-size=256m \
  -p 5090:5090 \
  -v /data/judge-testcase:/judge-testcase \
  --tmpfs /judge-tmp:rw,size=2g \
  -e JUDGER_AUTH_TOKEN="$JUDGER_TOKEN" \
  -e JUDGER_PARALLELISM=2 \
  --restart=unless-stopped \
  eduoj/judger:v1.1
```

> `/judge-tmp` 用 tmpfs 可显著提升编译速度（内存文件系统），建议分配 2~4GB。

### 5.5 Docker Compose

```yaml
# docker-compose.yml
version: "3.8"
services:
  judger:
    image: eduoj/judger:v1.1
    container_name: oj-judger
    privileged: true
    shm_size: "256m"
    ports:
      - "5090:5090"
    volumes:
      - judge-testcase:/judge-testcase
    tmpfs:
      - /judge-tmp:rw,size=2g
    environment:
      JUDGER_AUTH_TOKEN: ${JUDGER_AUTH_TOKEN}
      JUDGER_PARALLELISM: 8
      JUDGER_RELEASE: "true"
      JUDGER_TESTCASE_DIR: /judge-testcase
      JUDGER_TMP_DIR: /judge-tmp
    restart: unless-stopped

volumes:
  judge-testcase:
    driver: local
```

```bash
JUDGER_AUTH_TOKEN=$(openssl rand -hex 32) docker compose up -d
```

---

## 6. 编译工具链验证

容器启动后，验证所有编译器可用：

```bash
# 检查编译器
docker exec oj-judger /bin/sh -c "
  echo '=== Compiler Availability ==='
  for c in gcc g++ javac java python3 go; do
    path=\$(which \$c 2>/dev/null || echo 'NOT FOUND')
    if [ \"\$path\" != 'NOT FOUND' ]; then
      ver=\$(\$c --version 2>&1 | head -1)
      echo \"✅ \$c: \$ver\"
    else
      echo \"❌ \$c: NOT FOUND\"
    fi
  done
"
```

预期输出全部 ✅。

### 快速功能验证

```bash
# 验证 C++ 编译+运行
curl -s -X POST http://localhost:5090/api/judge \
  -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $JUDGER_TOKEN" \
  -d '{
    "tcId": "smoke-test",
    "submissionId": "smoke-1",
    "source": "#include <iostream>\nint main() {\n  int a,b;\n  std::cin>>a>>b;\n  std::cout<<a+b<<std::endl;\n  return 0;\n}",
    "language": "cpp17",
    "timeLimitMs": 1000,
    "memoryLimitMb": 256,
    "stopOnFirstFailure": true
  }'

# 预期：404 (tcId 不存在 — 说明服务正常响应)
```

---

## 7. Nginx 反向代理（可选）

```nginx
# /etc/nginx/sites-available/judger
upstream judger_backend {
    server 127.0.0.1:5090;
    # 多节点：
    # server 10.0.1.1:5090;
    # server 10.0.1.2:5090;
}

server {
    listen 443 ssl;
    server_name judger.example.com;

    ssl_certificate     /etc/ssl/certs/judger.pem;
    ssl_certificate_key /etc/ssl/private/judger.key;

    # 内网限制（可选）
    allow 10.0.0.0/8;
    deny all;

    location / {
        proxy_pass http://judger_backend;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;

        # SSE 长连接必需
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 180s;
        proxy_send_timeout 180s;
    }
}
```

> 关键：SSE 长连接需要 `proxy_buffering off` 和 `proxy_read_timeout` > 判题超时。

---

## 8. 监控接入

### 8.1 Prometheus

```yaml
# prometheus.yml
scrape_configs:
  - job_name: 'oj-judger'
    scrape_interval: 15s
    static_configs:
      - targets: ['judger:5090']
    # 如果需要 token 鉴权：
    # authorization:
    #   type: Bearer
    #   credentials: ${JUDGER_AUTH_TOKEN}
```

### 8.2 告警规则

```yaml
# judger-alerts.yml
groups:
  - name: oj-judger
    rules:
      # 判题服务不可用
      - alert: JudgerDown
        expr: up{job="oj-judger"} == 0
        for: 1m
        labels:
          severity: critical
        annotations:
          summary: "oj-judger 不可达"

      # 判题服务降级（所有槽满 + 排队）
      - alert: JudgerDegraded
        expr: oj_judger_queued > 0 and oj_judger_running >= oj_judger_concurrency
        for: 5m
        labels:
          severity: warning
        annotations:
          summary: "oj-judger 降级运行（排队中）"

      # SE 率异常
      - alert: JudgerHighSE
        expr: rate(oj_judger_system_errors_total[5m]) > 0.1
        for: 5m
        labels:
          severity: warning
        annotations:
          summary: "oj-judger 系统错误率异常"

      # CE 率异常（可能是工具链故障）
      - alert: JudgerHighCE
        expr: rate(oj_judger_compile_errors_total[5m]) > 10
        for: 5m
        labels:
          severity: warning
        annotations:
          summary: "oj-judger 编译错误率异常升高"
```

### 8.3 健康检查脚本

```bash
#!/bin/bash
# health-check.sh — 用于外部监控系统 (cron / Nagios / UptimeRobot)

JUDGER_URL="${JUDGER_URL:-http://localhost:5090}"
RESP=$(curl -s -o /dev/null -w "%{http_code}" "$JUDGER_URL/api/health" --max-time 5)

if [ "$RESP" = "200" ]; then
    echo "OK: judger healthy"
    exit 0
else
    echo "CRITICAL: judger returned HTTP $RESP"
    exit 2
fi
```

---

## 9. 运维操作

### 9.1 常用命令

```bash
# 查看日志
docker logs -f oj-judger

# 查看实时状态
curl -s http://localhost:5090/api/health | python3 -m json.tool

# 查看 Prometheus 指标
curl -s http://localhost:5090/api/metrics

# 重启
docker restart oj-judger

# 进入容器
docker exec -it oj-judger /bin/sh

# 检查测试用例占用
du -sh /data/judge-testcase/* | sort -rh | head -10

# 清理 N 天前的测试用例（需谨慎！）
find /data/judge-testcase -type d -mtime +30 -exec rm -rf {} \;
```

### 9.2 升级流程

```bash
# 1. 构建新镜像
docker build -t eduoj/judger:v1.2 -f Dockerfile .

# 2. 滚动更新（无状态，可直接替换）
docker stop oj-judger
docker rm oj-judger
# 3. 用新镜像启动（挂载相同的 volume）
docker run -d \
  --name oj-judger \
  --privileged \
  --shm-size=256m \
  -p 5090:5090 \
  -v /data/judge-testcase:/judge-testcase \
  --tmpfs /judge-tmp:rw,size=2g \
  -e JUDGER_AUTH_TOKEN="$JUDGER_TOKEN" \
  -e JUDGER_PARALLELISM=8 \
  --restart=unless-stopped \
  eduoj/judger:v1.2

# 4. 验证
curl http://localhost:5090/api/health
```

### 9.3 多节点水平扩展

oj-judger 是无状态服务，可启动多个实例：

```bash
# 节点 1
docker run -d --name oj-judger-1 --privileged -p 5091:5090 ... eduoj/judger:v1.1

# 节点 2
docker run -d --name oj-judger-2 --privileged -p 5092:5090 ... eduoj/judger:v1.1

# OJ Backend 配置多个节点地址，或通过 Nginx 做负载均衡
```

> 注意：每个节点需要独立的 `/judge-testcase/` 和 `/judge-tmp/` 目录（或共享存储）。

### 9.4 删除测试用例

```bash
# 通过 API
curl -X DELETE http://localhost:5090/api/testcase/{tcId} \
  -H "Authorization: Bearer $JUDGER_TOKEN"

# 手动清理（慎用，停止服务后操作）
rm -rf /data/judge-testcase/{tcId}
```

---

## 10. 性能调优

### 10.1 parallelism 选择

| CPU 核数 | 推荐 parallelism | 说明 |
|---------|:--:|------|
| 4 核 | 4 | 紧密匹配 |
| 8 核 | 6~8 | 预留 2 核给编译工具链 |
| 16 核 | 12~14 | 允许编译并发 |
| 32 核 | 20~24 | Docker 容器内限制更保守 |

原则：每个 judge slot 对应一个 go-judge 容器，容器本身占用 ~20MB + 2×tmpfs，编译工具链（gcc/javac）会额外消耗 CPU。

### 10.2 内存估算

```
总内存 ≈ 基础 60MB + parallelism × (256MB + 编译内存限制)
```

| parallelism | 基础 | 每槽位 | 总内存 |
|:--:|------|--------|------|
| 4 | 60MB | 256+256 | ~2.1 GB |
| 8 | 60MB | 256+256 | ~4.2 GB |
| 12 | 60MB | 256+256 | ~6.2 GB |

> 给宿主机额外留 2GB 给 OS + Docker。

### 10.3 tmpfs 大小

```bash
# 每个容器默认 128MB tmpfs × 2 = 256MB
# parallelism=8 时需要 ~2GB
--tmpfs /judge-tmp:rw,size=2g
```

---

## 11. 安全建议

| 措施 | 配置 |
|------|------|
| Token 鉴权 | `JUDGER_AUTH_TOKEN` 必设，≥ 32 字符 |
| 内网隔离 | 防火墙只允许 Backend 访问 5090 |
| Seccomp | 编译时 `-tags seccomp` + 运行时 `seccomp.yaml` |
| clone3 快路径 | 默认关闭；稳定性验证后再设置 `JUDGER_ENABLE_CLONE3=true` |
| 非 root 运行 | Docker 容器内用非 root 用户（如需要可配 `USER 1000`） |
| 只读挂载 | mount.yaml 保持默认只读挂载 /bin, /usr, /lib |
| 定期更新 | 及时更新编译器工具链修补 CVE |

---

## 12. 故障排查

| 症状 | 可能原因 | 排查命令 |
|------|---------|---------|
| 容器无法启动 | 没有 `--privileged` | `docker logs oj-judger` 查看 cgroup 错误 |
| 判题返回全部 SE | 编译器未安装 | `docker exec oj-judger which gcc g++ javac python3 go` |
| 判题极慢 | tmpfs 太小或未挂载 | `df -h /judge-tmp` |
| 内存持续增长 | GC 未触发 | 检查 Prometheus `go_memstats_heap_inuse_bytes` |
| 判题超时 | parallelism 过高 | 降低 `JUDGER_PARALLELISM` |
| Seccomp 错误 | 白名单不完整 | 暂时去掉 `-seccomp-conf` 排查，补充缺失的 syscall |
| Backend 连不上 | Token 不一致 | `curl -H "Authorization: Bearer $TOKEN" /api/health` |
