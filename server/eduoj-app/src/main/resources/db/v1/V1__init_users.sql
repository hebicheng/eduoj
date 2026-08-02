-- 05 用户与权限 §3.1 User / §3.2 Session(会话吊销走 Redis,不建表)
-- roles/extra_grants 用 jsonb(00-技术栈 ADR#2)

CREATE TABLE users (
    id                 BIGSERIAL PRIMARY KEY,
    username           VARCHAR(64)  NOT NULL UNIQUE,           -- 登录名/学号工号
    handle             VARCHAR(32)  UNIQUE,                    -- @短名,个人主页路由(05 §7-2)
    real_name          VARCHAR(64)  NOT NULL,
    avatar_text        VARCHAR(8)   NOT NULL DEFAULT '',
    email              VARCHAR(128) UNIQUE,
    student_no         VARCHAR(64),
    class_name         VARCHAR(64),
    department         VARCHAR(64),
    roles              JSONB        NOT NULL DEFAULT '["USER"]',
    extra_grants       JSONB        NOT NULL DEFAULT '[]',     -- 个人附加授权能力码(05 §2.1 ▲)
    status             VARCHAR(16)  NOT NULL DEFAULT 'active', -- pending/inactive/active/locked/disabled
    password_hash      VARCHAR(256) NOT NULL,
    rating             INTEGER      NOT NULL DEFAULT 1500,     -- 03 §4.4 初始值
    solved             INTEGER      NOT NULL DEFAULT 0,
    submissions        INTEGER      NOT NULL DEFAULT 0,
    two_factor_enabled BOOLEAN      NOT NULL DEFAULT FALSE,
    two_factor_secret  VARCHAR(64),
    disabled_reason    VARCHAR(255),
    registered_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
    last_login_at      TIMESTAMPTZ,
    updated_at         TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX idx_users_status ON users (status);
CREATE INDEX idx_users_class ON users (class_name);
CREATE INDEX idx_users_roles ON users USING gin (roles);

-- 角色能力模板(05 FR-U0307:出厂内置,仅超管可调;seed 由应用启动时按 Role.defaultCapabilities 写入)
CREATE TABLE role_templates (
    role         VARCHAR(16) PRIMARY KEY,
    capabilities JSONB       NOT NULL,
    updated_by   BIGINT,
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 站内通知(05 §3.3)
CREATE TABLE notifications (
    id         BIGSERIAL PRIMARY KEY,
    user_id    BIGINT      NOT NULL REFERENCES users (id),
    type       VARCHAR(24) NOT NULL,
    title      VARCHAR(128) NOT NULL,
    body       TEXT        NOT NULL DEFAULT '',
    link_to    VARCHAR(255),
    read       BOOLEAN     NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_notifications_user ON notifications (user_id, read, created_at DESC);
