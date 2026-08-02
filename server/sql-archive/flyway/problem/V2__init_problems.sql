-- 01 题目模块 §4.1 Problem
-- P1 简化:题面(statement/输入输出/样例/限制)内联主表,题面版本历史表(problem_versions)、
--         测试数据表(testcases/subtasks)、审批单表后续里程碑再建。
-- 全局 Flyway 版本号唯一:V1=user, V2=problem。

CREATE TABLE problems (
    id                VARCHAR(32)  PRIMARY KEY,              -- 业务ID,如 "P1001"
    display_index     INTEGER,
    title             VARCHAR(255) NOT NULL,
    type              VARCHAR(16)  NOT NULL DEFAULT 'program', -- program/function/blank(填空题,§4.5)
    difficulty        VARCHAR(8)   NOT NULL DEFAULT 'easy',    -- easy/mid/hard
    status            VARCHAR(16)  NOT NULL DEFAULT 'draft',   -- draft/published/retired/archived
    visibility        VARCHAR(16)  NOT NULL DEFAULT 'private', -- public/course/contest/private
    owner_type        VARCHAR(16)  NOT NULL DEFAULT 'platform',-- platform/admin/teacher
    creator_id        BIGINT,
    course_id         VARCHAR(32),
    tags              JSONB        NOT NULL DEFAULT '[]',
    knowledge_tag     VARCHAR(64),
    source            VARCHAR(64),
    practice_mode     VARCHAR(8)   NOT NULL DEFAULT 'acm',     -- acm/ioi(题库练习赛制,§4.1)
    -- 题面(内联,后续版本化拆表)
    statement         TEXT,
    input_description TEXT,
    output_description TEXT,
    sample_input      TEXT,
    sample_output     TEXT,
    time_limit_ms     INTEGER      NOT NULL DEFAULT 1000,
    memory_limit_mb   INTEGER      NOT NULL DEFAULT 256,
    version_no        INTEGER      NOT NULL DEFAULT 1,
    testdata_version  INTEGER      NOT NULL DEFAULT 1,
    judge_config      JSONB,
    -- 派生统计缓存(§4.1;重判/提交后更新)
    submission_count  INTEGER      NOT NULL DEFAULT 0,
    accepted_count    INTEGER      NOT NULL DEFAULT 0,
    reference_count   INTEGER      NOT NULL DEFAULT 0,        -- 被引用数(admin-problem "被引用"列)
    created_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX idx_problems_status ON problems (status);
CREATE INDEX idx_problems_visibility ON problems (visibility);
CREATE INDEX idx_problems_type ON problems (type);
CREATE INDEX idx_problems_difficulty ON problems (difficulty);
CREATE INDEX idx_problems_creator ON problems (creator_id);
CREATE INDEX idx_problems_tags ON problems USING gin (tags);
