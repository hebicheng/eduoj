-- FR-P0222 讨论增强:comments 加 discussion_id(级联删除用) + reports 表(举报)
-- 全局 Flyway 版本号唯一:V17。

-- comments 加 discussion_id 列(顶层 = 所在讨论 id,回复 = 所属顶层讨论 id)
ALTER TABLE comments ADD COLUMN IF NOT EXISTS discussion_id VARCHAR(32);
CREATE INDEX idx_comments_discussion ON comments (discussion_id);

-- 讨论举报(内容审核)
CREATE TABLE IF NOT EXISTS reports (
    id                VARCHAR(32)  PRIMARY KEY,
    target_type       VARCHAR(16)  NOT NULL,                   -- 'discussion' | 'comment'
    target_id         VARCHAR(32)  NOT NULL,
    reporter_id       BIGINT       NOT NULL,
    reason            VARCHAR(500) NOT NULL,
    status            VARCHAR(12)  NOT NULL DEFAULT 'pending',  -- 'pending' | 'approved' | 'rejected'
    created_at        TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX idx_reports_target ON reports (target_type, target_id);
CREATE INDEX idx_reports_status ON reports (status);
