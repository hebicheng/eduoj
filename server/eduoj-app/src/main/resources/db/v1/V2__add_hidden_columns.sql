-- 课程/作业/考试「隐藏」能力：已发布但对学生端不可见（管理端仍可见可操作）
-- 归档（archived）是只读可见；隐藏（hidden）是学生端完全不可见，两者独立维度
ALTER TABLE courses ADD COLUMN IF NOT EXISTS hidden boolean DEFAULT false NOT NULL;
ALTER TABLE assignments ADD COLUMN IF NOT EXISTS hidden boolean DEFAULT false NOT NULL;
