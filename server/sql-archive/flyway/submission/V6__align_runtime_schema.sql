-- Align current MyBatis entities with the schema used by the submission/runtime flow.
-- These columns were added in code after the original V2/V3/V4 migrations.

ALTER TABLE problems
    ADD COLUMN IF NOT EXISTS samples JSONB NOT NULL DEFAULT '[]',
    ADD COLUMN IF NOT EXISTS constraints TEXT;

ALTER TABLE problem_testcase
    ADD COLUMN IF NOT EXISTS synced_at TIMESTAMPTZ;

ALTER TABLE submissions
    ADD COLUMN IF NOT EXISTS testcase_results JSONB NOT NULL DEFAULT '[]';
