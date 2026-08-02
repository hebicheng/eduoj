-- FR-P0222/V18: 讨论新增 status 字段(已采纳标记)
-- 全局 Flyway 版本号唯一:V18。

ALTER TABLE discussions ADD COLUMN IF NOT EXISTS status VARCHAR(12) NOT NULL DEFAULT 'active';
CREATE INDEX IF NOT EXISTS idx_discussions_status ON discussions (problem_id, status);
