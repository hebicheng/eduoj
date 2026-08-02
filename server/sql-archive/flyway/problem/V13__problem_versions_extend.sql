-- 版本快照表补全字段: 题目基本信息(type/difficulty/tags/source/practiceMode/visibility/blankScore)
ALTER TABLE problem_versions ADD COLUMN IF NOT EXISTS type VARCHAR(16) NOT NULL DEFAULT 'program';
ALTER TABLE problem_versions ADD COLUMN IF NOT EXISTS difficulty VARCHAR(8) NOT NULL DEFAULT 'easy';
ALTER TABLE problem_versions ADD COLUMN IF NOT EXISTS source VARCHAR(64);
ALTER TABLE problem_versions ADD COLUMN IF NOT EXISTS practice_mode VARCHAR(8) NOT NULL DEFAULT 'acm';
ALTER TABLE problem_versions ADD COLUMN IF NOT EXISTS visibility VARCHAR(16) NOT NULL DEFAULT 'private';
ALTER TABLE problem_versions ADD COLUMN IF NOT EXISTS tags JSONB NOT NULL DEFAULT '[]';
ALTER TABLE problem_versions ADD COLUMN IF NOT EXISTS blank_score INTEGER DEFAULT 100;
