-- 练习克隆题 sourceContextType 从 'contest' 迁移为 'practice'（docs/23 §3.4 修正）。
-- 背景：练习克隆题此前沿用 'contest'，导致问题模块"比赛题"tab（applyContextTypeFilter 只排 origin='course'）混入练习题。
-- 从 2026-08 起练习克隆题写入即 'practice'；本脚本负责修正既有存量数据。
-- 幂等：重复执行命中已迁移行时 UPDATE 为 no-op。
UPDATE problems
SET source_context_type = 'practice'
WHERE kind = 'context'
  AND source_context_type = 'contest'
  AND source_context_id IN (SELECT id::text FROM contests WHERE origin = 'practice');
