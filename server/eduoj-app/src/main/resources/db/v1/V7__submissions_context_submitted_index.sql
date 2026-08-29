-- 提交中心全局公开视图的排序/聚合索引：
--   list:    WHERE context_type = 'public' ORDER BY submitted_at DESC LIMIT n
--   summary: WHERE context_type = ? AND (rejudge_run_kind='submit' OR NULL) 聚合计数
-- 原有索引均不含 (context_type, submitted_at) 组合，全局公开路径此前只能全分区排序。
CREATE INDEX IF NOT EXISTS idx_submissions_context_submitted
    ON submissions USING btree (context_type, submitted_at DESC);
