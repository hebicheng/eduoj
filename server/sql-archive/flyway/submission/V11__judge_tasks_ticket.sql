-- V11: 异步队列 + SSE 实时返回到前端
-- 1) judge_tasks 补 run_kind（区分 submit/run）+ testcase_version（与 problem_testcase 命名对齐，不用 testdata）
-- 2) submission_id 允许 NULL（run 场景不关联 submission）+ 去掉 UNIQUE 约束（run 重跑 / 补偿入队允许重复）
-- 3) stream_tickets 存 Redis，不入库

ALTER TABLE judge_tasks
    ADD COLUMN IF NOT EXISTS run_kind         VARCHAR(8) NOT NULL DEFAULT 'submit',
    ADD COLUMN IF NOT EXISTS testcase_version INTEGER    NOT NULL DEFAULT 1;

-- run 场景允许 submission_id 为空（/run 不落库）
ALTER TABLE judge_tasks ALTER COLUMN submission_id DROP NOT NULL;

-- 去掉 submission_id UNIQUE（runId 可能重复入队）
ALTER TABLE judge_tasks DROP CONSTRAINT IF EXISTS judge_tasks_submission_id_key;

-- started_at IS NULL 兜底扫描索引
CREATE INDEX IF NOT EXISTS idx_judge_tasks_scan
    ON judge_tasks (priority, enqueued_at) WHERE started_at IS NULL;
