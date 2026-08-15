-- 重复虚拟参赛(覆盖式)配套：同一 (contest_id, user_id, virtual) 最多一条记录
-- 背景：放开赛后重复虚拟后，并发双击「开始虚拟赛」可能双插两条 virtual 记录，
-- 而 findRegistration 用 selectOne 会因多行抛 TooManyResultsException（500）。
-- 同时该唯一约束也覆盖正式进入（enter）的同类竞态。
-- 先清理历史重复（保留 id 最小 = 最早的一条），再加唯一索引。

DELETE FROM contest_registrations a
USING contest_registrations b
WHERE a.contest_id = b.contest_id
  AND a.user_id = b.user_id
  AND a.virtual = b.virtual
  AND a.id > b.id;

CREATE UNIQUE INDEX IF NOT EXISTS uq_contest_registrations_contest_user_virtual
    ON contest_registrations (contest_id, user_id, virtual);
