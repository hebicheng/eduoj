-- 系统设置（06 系统管理）：
-- 1. system_configs：平台配置按分组 key 存 jsonb（site / account / security / mail），
--    便于分组读写与审计（整组 diff）；Redis 缓存 system:config，写时失效。
-- 2. audit_logs：通用审计日志（系统配置变更、危险操作等），复用比赛模块 contest_audit_logs 的模式推广到全站。
CREATE TABLE IF NOT EXISTS system_configs (
    key        varchar(32) PRIMARY KEY,
    value      jsonb NOT NULL,
    updated_by bigint,
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id          bigserial PRIMARY KEY,
    actor_id    bigint,
    actor_role  varchar(16),
    action      varchar(64) NOT NULL,
    object_type varchar(32),
    object_id   varchar(64),
    detail      jsonb,
    ip_hash     varchar(64),
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs (action);
CREATE INDEX IF NOT EXISTS idx_audit_logs_object ON audit_logs (object_type, object_id);
