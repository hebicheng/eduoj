# go-judge 判题机镜像：基于官方沙箱 + 编译工具链
# 构建：docker build -t eduoj/judge:latest .
# 运行：docker run -d --name eduoj-judge --privileged -p 5050:5050 eduoj/judge:latest
# --privileged 是 go-judge 沙箱要求（cgroup/namespace 隔离）
FROM criyle/go-judge:latest

LABEL description="EduOJ Judge Node with compilers for C/C++/Java/Python"

# 更换国内源加速（清华源，可根据需要切换）
RUN sed -i 's/deb.debian.org/mirrors.tuna.tsinghua.edu.cn/g' /etc/apt/sources.list.d/debian.sources 2>/dev/null; \
    sed -i 's/archive.ubuntu.com/mirrors.tuna.tsinghua.edu.cn/g' /etc/apt/sources.list 2>/dev/null; \
    true

RUN apt-get update && apt-get install -y --no-install-recommends \
    # C / C++
    gcc g++ make \
    # Java
    openjdk-17-jdk \
    # Python
    python3 \
    # 其他工具
    time \
    && rm -rf /var/lib/apt/lists/*

# 创建工作目录
RUN mkdir -p /judge/workspace && chmod 777 /judge/workspace

# go-judge 默认端口
EXPOSE 5050

# 启动 go-judge (使用内置 entrypoint 或直接启动)
# 官方镜像已自带了 entrypoint，这里指定参数
CMD ["-http-addr", ":5050", "-enable-memory-limit", "-enable-cpu-rate", "-dir", "/judge/workspace"]
