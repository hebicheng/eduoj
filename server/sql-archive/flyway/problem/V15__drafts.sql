-- 01 §4.1 / FR-P0232: 草稿自动保存(语言+代码),按场景区分,不产生提交记录
-- 全局 Flyway 版本号唯一:V15。唯一键(user,problem,context)保证每场景一份草稿。

CREATE TABLE drafts (
    id                BIGSERIAL    PRIMARY KEY,
    user_id           BIGINT       NOT NULL,
    problem_id        VARCHAR(32)  NOT NULL,
    context_type      VARCHAR(16)  NOT NULL DEFAULT 'public',  -- public/course/homework/contest/exam
    context_id        VARCHAR(32),                             -- 场景引用 ID(public 为 NULL)
    language          VARCHAR(16)  NOT NULL DEFAULT 'cpp17',
    code              TEXT         NOT NULL DEFAULT '',
    updated_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
    created_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT uq_drafts_user_problem_context UNIQUE (user_id, problem_id, context_type, context_id)
);

CREATE INDEX idx_drafts_user_problem ON drafts (user_id, problem_id);
CREATE INDEX idx_drafts_updated_at ON drafts (updated_at);
