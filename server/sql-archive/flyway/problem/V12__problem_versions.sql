-- 01 题目模块 §4.1: 题面版本历史表(不可变快照)
-- 每次内容字段(statement/样例/限制/judgeConfig 等)变更前,保存一份不可变快照。
-- 活动(比赛/作业/考试)发布时可冻结到某个版本,防止赛中改题破坏公平。

CREATE TABLE problem_versions (
    id                BIGSERIAL    PRIMARY KEY,
    problem_id        VARCHAR(32)  NOT NULL REFERENCES problems(id) ON DELETE CASCADE,
    version_no        INTEGER      NOT NULL,               -- 对应 problems.version_no(快照时的值)
    -- 题面内容(不可变快照)
    title             VARCHAR(255) NOT NULL,
    statement         TEXT,
    input_description TEXT,
    output_description TEXT,
    sample_input      TEXT,
    sample_output     TEXT,
    samples           JSONB        NOT NULL DEFAULT '[]',  -- [{input, output, explanation?}]
    constraints       TEXT,
    time_limit_ms     INTEGER      NOT NULL DEFAULT 1000,
    memory_limit_mb   INTEGER      NOT NULL DEFAULT 256,
    judge_config      JSONB,                                -- checkerType/stopOnFirstFailure/spj/functionTemplates/blankConfig/allowedLanguages
    hints             JSONB        NOT NULL DEFAULT '[]',  -- [{title, body}]
    -- 元数据
    edited_by         BIGINT,                               -- 谁触发了这一版本
    change_note       VARCHAR(500),                         -- 变更说明(可选)
    frozen            BOOLEAN      NOT NULL DEFAULT false,  -- 是否被活动冻结
    created_at        TIMESTAMPTZ  NOT NULL DEFAULT now()   -- 快照创建时间
);

CREATE INDEX idx_problem_versions_problem ON problem_versions (problem_id, version_no DESC);
CREATE UNIQUE INDEX idx_problem_versions_unique ON problem_versions (problem_id, version_no);
