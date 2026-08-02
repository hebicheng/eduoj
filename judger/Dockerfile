# oj-judger 判题服务镜像
# 构建：docker build -t eduoj/judger:v1.1 .
# 运行：docker run -d --name oj-judger --privileged -p 5090:5090 \
#          -e JUDGER_AUTH_TOKEN=xxx eduoj/judger:v1.1
# --privileged 是 go-judge 沙箱 cgroup/namespace 隔离所必需

# ── 编译阶段 ──
FROM golang:1.25-alpine AS builder
WORKDIR /build
COPY . .
# seccomp 标签启用系统调用过滤（推荐）
RUN CGO_ENABLED=0 go build -tags seccomp -ldflags="-s -w" -o oj-judger ./cmd/oj-judger

# ── 运行阶段 ──
FROM alpine:3.21

LABEL description="EduOJ Judge Service (oj-judger) with C/C++/Java/Python/Go toolchains"

# 安装编译器工具链
RUN apk add --no-cache \
    # C / C++
    gcc g++ make \
    # Java 21
    openjdk21-jdk \
    # Python 3
    python3 \
    # Go
    go \
    # 运维工具
    bash curl

# 复制二进制
COPY --from=builder /build/oj-judger /usr/local/bin/oj-judger

# 复制沙箱配置
COPY --from=builder /build/mount.yaml /etc/oj-judger/mount.yaml
COPY --from=builder /build/seccomp.yaml /etc/oj-judger/seccomp.yaml

# 工作目录
RUN mkdir -p /judge-testcase /judge-tmp

EXPOSE 5090

# 默认配置，可通过环境变量覆盖
ENV JUDGER_RELEASE=true
ENV JUDGER_TESTCASE_DIR=/judge-testcase
ENV JUDGER_TMP_DIR=/judge-tmp
ENV JUDGER_MOUNT_CONF=/etc/oj-judger/mount.yaml
ENV JUDGER_SECCOMP_CONF=/etc/oj-judger/seccomp.yaml

CMD ["oj-judger", "-http-addr=:5090"]
