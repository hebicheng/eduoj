-- 重判功能: 提交表增加重判标记 + 题目表增加重判版本号
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS rejudged_from VARCHAR(32);
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS rejudge_run_kind VARCHAR(8) DEFAULT 'submit';
ALTER TABLE problems ADD COLUMN IF NOT EXISTS rejudge_version INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_submissions_rejudged_from ON submissions (rejudged_from);
CREATE INDEX IF NOT EXISTS idx_submissions_problem_rejudge ON submissions (problem_id, rejudge_run_kind);
