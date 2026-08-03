-- V29 比赛活动来源标记：课程作业/考试创建的私有活动标记 origin='course'
-- （列表/日历对普通用户与管理视图均过滤，避免课程活动出现在比赛列表中）
ALTER TABLE contests ADD COLUMN IF NOT EXISTS origin VARCHAR(16);
CREATE INDEX IF NOT EXISTS idx_contests_origin ON contests(origin);
