ALTER TABLE submissions ADD COLUMN IF NOT EXISTS contest_run_kind VARCHAR(16);
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS contest_score_eligible BOOLEAN;
CREATE INDEX IF NOT EXISTS idx_submissions_contest_score_eligible
    ON submissions (context_id, contest_run_kind, contest_score_eligible)
    WHERE context_type = 'contest';
