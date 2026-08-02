-- V9: 填空题满分（仅 type='blank' 时使用，默认 100，教师可自定义）。编程/函数题仍以测试点分值为准。
-- 注意：旧 V8 (problem_max_score) 已从此环境移除，统一用 V9 的 blank_score 命名。
ALTER TABLE problems DROP COLUMN IF EXISTS max_score;
ALTER TABLE problems ADD COLUMN IF NOT EXISTS blank_score INTEGER NOT NULL DEFAULT 100;
