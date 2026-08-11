-- 比赛置顶（列表 Hero 轮播）：任意状态可置顶，管理端手动设置
ALTER TABLE contests ADD COLUMN IF NOT EXISTS pinned BOOLEAN DEFAULT FALSE;
