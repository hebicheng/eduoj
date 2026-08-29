-- 提交中心关键字搜索索引（配合 applySubmissionKeyword 的改写）：
--   * 提交 ID 前缀匹配：LOWER(id) LIKE 'kw%' 走 lower(id) 的 text_pattern_ops 表达式索引
--   * 语言 IN 精确匹配：language 列 btree（低基数，BitmapOr 组合扫描用）
-- 两者落地前，含关键字的 OR 链只能全表顺序扫描 submissions
CREATE INDEX IF NOT EXISTS idx_submissions_id_lower_pattern
    ON submissions USING btree (lower(id) varchar_pattern_ops);
CREATE INDEX IF NOT EXISTS idx_submissions_language
    ON submissions USING btree (language);
