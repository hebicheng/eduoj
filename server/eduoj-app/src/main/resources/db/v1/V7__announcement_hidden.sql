-- 公告增加隐藏能力（hidden=true 时对普通用户不可见，管理端可见）
ALTER TABLE announcements ADD COLUMN IF NOT EXISTS hidden BOOLEAN NOT NULL DEFAULT FALSE;
