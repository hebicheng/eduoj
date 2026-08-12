-- V2: 发气球确认状态由「题号 label」改为「题目 ID (problem_id)」
-- 背景：气球配置/确认此前按 label 关联，改题号（A→B）后关联丢失。
--       现改为稳定标识 problem_id，改题号不再影响发气球确认状态。
--
-- 注意：历史 problem_label 记录无法可靠转换为 problem_id（label 可能已被修改），
--       开发/测试环境直接清空。若需保留数据请先自行按 label→problem_id 映射转换后再执行本迁移。

DELETE FROM contest_balloon_deliveries;

ALTER TABLE contest_balloon_deliveries DROP COLUMN IF EXISTS problem_label;
ALTER TABLE contest_balloon_deliveries ADD COLUMN problem_id integer NOT NULL;

DROP INDEX IF EXISTS idx_contest_balloon_uk;
CREATE UNIQUE INDEX idx_contest_balloon_uk ON contest_balloon_deliveries (contest_id, user_id, problem_id);
