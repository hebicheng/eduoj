-- 考试监控/事件查询按 session_id 过滤，原表仅有 (contest_id, received_at) 索引；
-- 会话级查询（最新客户端、事件计数、心跳幂等）随历史数据增长退化为全表扫描
CREATE INDEX IF NOT EXISTS idx_exam_events_session
    ON contest_exam_events USING btree (session_id, received_at DESC);

-- 用户评分排名（COUNT(*) FROM users WHERE status='active' AND rating > ?）此前全表扫描
CREATE INDEX IF NOT EXISTS idx_users_status_rating
    ON users USING btree (status, rating);
