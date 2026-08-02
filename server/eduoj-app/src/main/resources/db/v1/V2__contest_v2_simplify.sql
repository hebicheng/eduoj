-- EduOJ v2: 比赛模块简化 —— 去报名、4态生命周期、封榜解绑
-- 关联需求: docs/03-比赛模块需求文档.md v2.0

-- 1. 回退旧状态值: draft/upcoming → waiting
UPDATE contests SET lifecycle_status = 'waiting'
WHERE lifecycle_status IN ('draft', 'upcoming');

-- 2. 删除报名相关字段(系统已改为免报名,进入即参赛)
ALTER TABLE contests DROP COLUMN IF EXISTS require_registration;
ALTER TABLE contests DROP COLUMN IF EXISTS registration_open_at;
ALTER TABLE contests DROP COLUMN IF EXISTS allow_late_join;

-- 3. lifecycle_status 默认值对齐为 waiting(新比赛创建态)
ALTER TABLE contests ALTER COLUMN lifecycle_status SET DEFAULT 'waiting';

-- 4. contest_registrations 保留(仍用于记录参赛/虚拟参赛),无需结构变更
-- 5. contest_standing_rows 保留(物化榜单),无需结构变更
-- 6. contest_standing_meta 保留(封榜元数据 + updatedAt),无需结构变更

-- 7. 相关索引重建(lifecycle_status 值域缩小,无需重建;保留兼容)
--    若存在旧索引依赖已删字段则清理,实际无需操作
