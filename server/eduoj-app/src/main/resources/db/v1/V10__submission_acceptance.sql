-- 19-digit IDs are disjoint from the old yyyyMMdd + six-digit suffix.
CREATE SEQUENCE judge_target_seq AS bigint START 1000000000000000000 CACHE 64;
ALTER TABLE submissions ADD COLUMN request_id varchar(64);
CREATE UNIQUE INDEX uq_submissions_request ON submissions(user_id, request_id) WHERE request_id IS NOT NULL;
ALTER TABLE judge_tasks ADD COLUMN generation bigint NOT NULL DEFAULT 0;
ALTER TABLE judge_tasks ADD COLUMN lease_id varchar(36);
CREATE INDEX idx_judge_tasks_started ON judge_tasks(started_at) WHERE started_at IS NOT NULL;

-- Broker delivery is independent of the worker lease. Existing messages get a grace period.
ALTER TABLE judge_tasks
    ADD COLUMN testcase_id varchar(64),
    ADD COLUMN dispatch_id varchar(36),
    ADD COLUMN dispatch_failures integer NOT NULL DEFAULT 0,
    ADD COLUMN confirmed_at timestamptz,
    ADD COLUMN next_dispatch_at timestamptz NOT NULL DEFAULT now();
UPDATE judge_tasks SET next_dispatch_at = now() + interval '120 seconds' WHERE started_at IS NULL;
CREATE INDEX idx_judge_tasks_dispatch ON judge_tasks(next_dispatch_at)
    WHERE started_at IS NULL AND run_kind IN ('submit','rejudge');
