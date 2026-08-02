-- 01 FR-P0221/222: 题解(唯一官方,每题 1 条) + 讨论(社区,每题多条) + 共用评论
-- 全局 Flyway 版本号唯一:V16。

CREATE TABLE solutions (
    id                VARCHAR(32)  PRIMARY KEY,
    problem_id        VARCHAR(32)  NOT NULL UNIQUE,            -- 唯一官方题解(每题 1 条)
    author_id         BIGINT       NOT NULL,
    content_markdown  TEXT         NOT NULL DEFAULT '',
    language          VARCHAR(16),
    created_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX idx_solutions_problem ON solutions (problem_id);

CREATE TABLE discussions (
    id                VARCHAR(32)  PRIMARY KEY,
    problem_id        VARCHAR(32)  NOT NULL,
    author_id         BIGINT       NOT NULL,
    title             VARCHAR(140) NOT NULL,
    content_markdown  TEXT         NOT NULL DEFAULT '',
    upvote_count      INTEGER      NOT NULL DEFAULT 0,
    created_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX idx_discussions_problem ON discussions (problem_id, created_at DESC);

CREATE TABLE comments (
    id                VARCHAR(32)  PRIMARY KEY,
    parent_type       VARCHAR(16)  NOT NULL,                   -- 'solution' | 'discussion'
    parent_id         VARCHAR(32)  NOT NULL,
    author_id         BIGINT       NOT NULL,
    content_markdown  TEXT         NOT NULL DEFAULT '',
    created_at        TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX idx_comments_parent ON comments (parent_type, parent_id, created_at);

-- 讨论点赞幂等表(一人一赞)
CREATE TABLE discussion_votes (
    discussion_id     VARCHAR(32)  NOT NULL,
    user_id           BIGINT       NOT NULL,
    created_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
    PRIMARY KEY (discussion_id, user_id)
);
