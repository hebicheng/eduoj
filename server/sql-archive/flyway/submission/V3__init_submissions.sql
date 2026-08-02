-- 02 提交与判题 §4.1 Submission / §4.2 JudgeTask / TestcaseResult
-- 全局 Flyway 版本号唯一:V1=user, V2=problem, V3=submission。

CREATE TABLE submissions (
    id                  VARCHAR(32)  PRIMARY KEY,              -- 业务ID,如 "S20260702000001"
    user_id             BIGINT       NOT NULL REFERENCES users (id),
    problem_id          VARCHAR(32)  NOT NULL REFERENCES problems (id),
    context_type        VARCHAR(16)  NOT NULL DEFAULT 'public', -- public/course/homework/contest/exam
    context_id          VARCHAR(32),                            -- 活动ID(courseId/homeworkId/contestId等)
    language            VARCHAR(16),                            -- 编程语言key;blank题为null
    code                TEXT,                                   -- 提交代码;blank题为null
    code_length         INTEGER      NOT NULL DEFAULT 0,
    answer              TEXT,                                   -- 填空题答案;仅type='blank'时使用
    verdict             VARCHAR(16)  NOT NULL DEFAULT 'PENDING',-- AC/WA/TLE/MLE/RE/CE/PE/OLE/SE/PENDING
    score               INTEGER      NOT NULL DEFAULT 0,        -- 0-100
    time_ms             INTEGER,
    memory_kb           INTEGER,
    judge_status        VARCHAR(16)  NOT NULL DEFAULT 'queued', -- queued/compiling/running/finished/failed
    compile_output      TEXT,                                   -- CE时的编译器输出(截断至16KB)
    problem_version_no  INTEGER      NOT NULL DEFAULT 1,
    testdata_version    INTEGER      NOT NULL DEFAULT 1,
    judge_node_id       VARCHAR(32),
    rejudged_from       VARCHAR(32),                            -- 重判前结果快照ID(审计)
    ip                  VARCHAR(45)  NOT NULL DEFAULT '0.0.0.0',-- 提交者IP(IPv6兼容)
    submitted_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
    judged_at           TIMESTAMPTZ
);

CREATE INDEX idx_submissions_user ON submissions (user_id, submitted_at DESC);
CREATE INDEX idx_submissions_problem ON submissions (problem_id, submitted_at DESC);
CREATE INDEX idx_submissions_context ON submissions (context_type, context_id);
CREATE INDEX idx_submissions_verdict ON submissions (verdict);
CREATE INDEX idx_submissions_judge_status ON submissions (judge_status);

-- 测试点明细(02 §4.1:单独存储,详情接口按可见性过滤后返回)
CREATE TABLE testcase_results (
    id              BIGSERIAL PRIMARY KEY,
    submission_id   VARCHAR(32)  NOT NULL REFERENCES submissions (id) ON DELETE CASCADE,
    testcase_index  INTEGER      NOT NULL,                      -- 测试点序号(1-based)
    verdict         VARCHAR(16)  NOT NULL DEFAULT 'PENDING',
    score           INTEGER      NOT NULL DEFAULT 0,
    time_ms         INTEGER,
    memory_kb       INTEGER,
    input           TEXT,                                       -- 样例输入(仅full可见)
    expected_output TEXT,                                       -- 期望输出
    user_output     TEXT,                                       -- 用户实际输出(截断)
    UNIQUE (submission_id, testcase_index)
);

CREATE INDEX idx_testcase_results_submission ON testcase_results (submission_id);

-- 判题任务队列(02 §4.2:持久化,重启不丢)
CREATE TABLE judge_tasks (
    id              VARCHAR(32)  PRIMARY KEY,
    submission_id   VARCHAR(32)  NOT NULL UNIQUE REFERENCES submissions (id),
    priority        INTEGER      NOT NULL DEFAULT 2,            -- 0考试/比赛 > 1作业 > 2练习 > 3重判
    attempts        INTEGER      NOT NULL DEFAULT 0,            -- 失败重试计数
    enqueued_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    started_at      TIMESTAMPTZ,
    node_id         VARCHAR(32)
);

CREATE INDEX idx_judge_tasks_priority ON judge_tasks (priority, enqueued_at);
CREATE INDEX idx_judge_tasks_node ON judge_tasks (node_id);
