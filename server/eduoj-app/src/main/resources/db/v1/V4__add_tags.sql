-- V4: 标签库（全局唯一；pending=待审核 / approved=已通过 / rejected=已驳回）
-- 题目保存时新标签自动入库（pending），审核通过后进入全站候选联想池并可对外展示
CREATE TABLE IF NOT EXISTS tags (
    id          BIGSERIAL PRIMARY KEY,
    name        VARCHAR(64) NOT NULL,
    status      VARCHAR(16) NOT NULL DEFAULT 'pending',
    created_by  BIGINT      NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    reviewed_by BIGINT,
    reviewed_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS uk_tags_name ON tags (name);
CREATE INDEX IF NOT EXISTS idx_tags_status ON tags (status);
