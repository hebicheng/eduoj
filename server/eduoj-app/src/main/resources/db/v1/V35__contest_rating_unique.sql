-- rating_records 幂等结算兜底（P0-6）：并发 finalize 可能重复插入 RatingRecord。
-- ① 清理历史重复（同一场比赛同一用户保留最早一条结算）；
-- ② 加 (contest_id, user_id) 唯一约束，配合 RatingRecordMapper.insertIfAbsent(ON CONFLICT DO NOTHING)。

-- ① 去重：保留 (contest_id, user_id) 分组内 settled_at 最早、id 字典序最小的一条
DELETE FROM rating_records a
USING rating_records b
WHERE a.contest_id = b.contest_id
  AND a.user_id = b.user_id
  AND (a.settled_at > b.settled_at
       OR (a.settled_at = b.settled_at AND a.id > b.id));

-- ② 唯一约束
ALTER TABLE rating_records
    ADD CONSTRAINT uq_rating_records_contest_user UNIQUE (contest_id, user_id);
