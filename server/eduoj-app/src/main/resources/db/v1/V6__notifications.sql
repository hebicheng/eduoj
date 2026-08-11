-- 通知系统 + 统一公告表（P0）
-- 注意：V1 初始 schema 曾预留过一张空 notifications 表（旧结构 body/link_to/read，从未写入数据），
-- 这里先 DROP 重建为统一结构（空表，无数据损失；幂等）
DROP TABLE IF EXISTS notifications;

CREATE TABLE notifications (
    id          BIGSERIAL PRIMARY KEY,
    user_id     BIGINT      NOT NULL,
    type        VARCHAR(32) NOT NULL,           -- audit/audit_result/interact/activity/announce/system
    title       VARCHAR(128) NOT NULL,          -- 列表摘要
    content     TEXT,                            -- 详情（可空）
    link        VARCHAR(256),                    -- 跳转地址
    biz_type    VARCHAR(32),                     -- problem/contest/course/assignment/tag
    biz_id      VARCHAR(64),
    actor_id    BIGINT,                          -- 触发人（null=系统）
    read_at     TIMESTAMPTZ,                     -- 已读时间；null=未读
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_notif_user_read ON notifications (user_id, read_at);
CREATE INDEX IF NOT EXISTS idx_notif_user_time ON notifications (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS announcements (
    id          BIGSERIAL PRIMARY KEY,
    scope       VARCHAR(16) NOT NULL DEFAULT 'system',  -- system | course | contest
    target_id   BIGINT,                                -- scope=course/contest 时的活动 id
    title       VARCHAR(128) NOT NULL,
    content_md  TEXT,
    pinned      BOOLEAN NOT NULL DEFAULT FALSE,
    author_id   BIGINT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_ann_scope ON announcements (scope, target_id, created_at DESC);
