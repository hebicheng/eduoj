-- V30 作业/考试配置字段（docs/16）：允许逾期提交、提交次数上限
ALTER TABLE assignments ADD COLUMN IF NOT EXISTS allow_late BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE assignments ADD COLUMN IF NOT EXISTS max_submissions INT;
