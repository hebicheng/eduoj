-- 01 题目模块 §4.3 测试数据（口径统一为 testcase）
-- 设计要点：
--   1. testcase 是**独立资源**——创建题目前就能先上传拿到 testcase_id（两步走：先上传拿 ID，再绑题目）；
--   2. 每个 testcase 可以绑定到一道题（bound_problem_id）；
--   3. 真实的 in/out 文件不进 DB，交给 oj-judger 按 tcId 存储；本表只登记 mate.json 与元数据；
--   4. 与提交表 V3 的 testdata_version 语义并存：一份 testcase 只有一个稳定 id，
--      换新数据 = 上传新 testcase → 拿新 id → 改 problems.testcase_id（相当于版本切换）。
-- 全局 Flyway 版本号唯一：V1=user, V2=problem, V3=submission, V4=problem-testcase。

CREATE TABLE problem_testcase (
    id                VARCHAR(64)  PRIMARY KEY,                 -- "TC-yyyymmdd-<rand>"，同时作为 oj-judger 的 tcId
    uploaded_by       BIGINT,                                    -- 上传者 users.id
    case_count        INTEGER      NOT NULL DEFAULT 0,           -- 包内 in/out 对个数（mate.json testcases 数组长度）
    total_bytes       BIGINT       NOT NULL DEFAULT 0,
    mate_json         JSONB        NOT NULL DEFAULT '{}',        -- 生成的 mate.json，方便后台复看
    bound_problem_id  VARCHAR(32),                               -- 已绑定到哪道题；未绑=null
    uploaded_at       TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX idx_problem_testcase_bound ON problem_testcase (bound_problem_id);
CREATE INDEX idx_problem_testcase_uploader ON problem_testcase (uploaded_by);

ALTER TABLE problems ADD COLUMN testcase_id VARCHAR(64);
CREATE INDEX idx_problems_testcase ON problems (testcase_id);
