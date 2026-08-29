-- =====================================================================
-- 清理蓝桥杯题目的多余空白（v2）：statement / constraints / hints body
-- 仅针对 source = 'lanqiao'，不碰 samples（样例参与判题逐字节比对，严禁改动）
--
-- v2 变更：空白字符类从 [ \t] 扩到 Unicode 空白：
--   全角空格 U+3000（本批 1942 处）、NBSP U+00A0、en/em/thin space U+2000-200A、
--   以及 BOM U+FEFF（全局删除，zero-width 无内容意义）。
--
-- 清理规则：
--   1) 行首空白：换行后的空格/制表符/全角空格等全部去掉（\n\n　　3；… → \n\n3；…）
--   2) 行尾空白：每行末尾的空白去掉
--   3) 连续空行：3 个及以上换行压缩成 1 个空行（\n\n）
--   4) 整段首尾空白去掉；BOM 全局删除
--
-- 注意：v1 已清理过一轮（半角空格，219 行）并已 COMMIT，本次 v1 备份表
--       problems_whitespace_backup_20260829 仍保留最原始值，回滚语句见文件末尾。
-- =====================================================================

-- ── [会话级清理函数] 只在本连接内存在，不留在数据库里 ─────────────────
CREATE OR REPLACE FUNCTION pg_temp.oj_clean_ws(v text) RETURNS text AS $$
    SELECT rtrim(ltrim(
        regexp_replace(
            regexp_replace(
                regexp_replace(
                    regexp_replace(v, '\ufeff', '', 'g'),          -- BOM 全局删
                    '(\r?\n)[ \t\u00a0\u2000-\u200a\u3000]+', E'\\1', 'g'),  -- 行首空白
                '[ \t\u00a0\u2000-\u200a\u3000]+(\r?\n)', E'\\1', 'g'),      -- 行尾空白
            '(\r?\n){3,}', E'\n\n', 'g'),                          -- 连续空行压缩
        E' \t\n\r\u00a0\u2000-\u200a\u3000'), E' \t\n\r\u00a0\u2000-\u200a\u3000')  -- 前者闭合 ltrim，后者闭合 rtrim
$$ LANGUAGE sql IMMUTABLE;

-- ── [预检] 受影响行数（不改数据）──────────────────────────────────────
SELECT
    count(*) FILTER (WHERE statement   ~ '\ufeff|\r?\n[ \t\u00a0\u2000-\u200a\u3000]+|^[ \t\u00a0\u2000-\u200a\u3000]+|[ \t\u00a0\u2000-\u200a\u3000]+\r?\n|(\r?\n){3,}|[ \t\r\n\u00a0\u2000-\u200a\u3000]+$') AS bad_statement,
    count(*) FILTER (WHERE constraints ~ '\ufeff|\r?\n[ \t\u00a0\u2000-\u200a\u3000]+|^[ \t\u00a0\u2000-\u200a\u3000]+|[ \t\u00a0\u2000-\u200a\u3000]+\r?\n|(\r?\n){3,}|[ \t\r\n\u00a0\u2000-\u200a\u3000]+$') AS bad_constraints,
    count(*) FILTER (WHERE hints IS NOT NULL
                      AND jsonb_typeof(hints) = 'array'
                      AND EXISTS (SELECT 1 FROM jsonb_array_elements(hints) e
                                  WHERE e->>'body' ~ '\ufeff|\r?\n[ \t\u00a0\u2000-\u200a\u3000]+|^[ \t\u00a0\u2000-\u200a\u3000]+|[ \t\u00a0\u2000-\u200a\u3000]+\r?\n|(\r?\n){3,}|[ \t\r\n\u00a0\u2000-\u200a\u3000]+$')) AS bad_hints,
    count(*) AS total_lanqiao
FROM problems
WHERE source = 'lanqiao';

-- 抽看某题清理前后对比（把 123 换成任意蓝桥题 id）：
-- SELECT id, left(statement, 200) AS before,
--        left(pg_temp.oj_clean_ws(statement), 200) AS after
-- FROM problems WHERE id = 123;

-- ── [执行] 备份 + 更新（默认 ROLLBACK，确认后放开 COMMIT）──────────────
BEGIN;

-- 备份本次仍需清理的行（v1 备份表已在，本表只记 v2 前状态；均保留）
CREATE TABLE IF NOT EXISTS problems_whitespace_backup_v2_20260829 AS
SELECT id, title, statement, constraints, hints, now() AS backed_up_at
FROM problems
WHERE source = 'lanqiao'
  AND (statement   ~ '\ufeff|\r?\n[ \t\u00a0\u2000-\u200a\u3000]+|^[ \t\u00a0\u2000-\u200a\u3000]+|[ \t\u00a0\u2000-\u200a\u3000]+\r?\n|(\r?\n){3,}|[ \t\r\n\u00a0\u2000-\u200a\u3000]+$'
    OR constraints ~ '\ufeff|\r?\n[ \t\u00a0\u2000-\u200a\u3000]+|^[ \t\u00a0\u2000-\u200a\u3000]+|[ \t\u00a0\u2000-\u200a\u3000]+\r?\n|(\r?\n){3,}|[ \t\r\n\u00a0\u2000-\u200a\u3000]+$'
    OR (hints IS NOT NULL AND jsonb_typeof(hints) = 'array'
        AND EXISTS (SELECT 1 FROM jsonb_array_elements(hints) e
                    WHERE e->>'body' ~ '\ufeff|\r?\n[ \t\u00a0\u2000-\u200a\u3000]+|^[ \t\u00a0\u2000-\u200a\u3000]+|[ \t\u00a0\u2000-\u200a\u3000]+\r?\n|(\r?\n){3,}|[ \t\r\n\u00a0\u2000-\u200a\u3000]+$')));

-- 文本列：statement
UPDATE problems
SET statement   = NULLIF(pg_temp.oj_clean_ws(statement), ''),
    updated_at  = now()
WHERE source = 'lanqiao'
  AND statement ~ '\ufeff|\r?\n[ \t\u00a0\u2000-\u200a\u3000]+|^[ \t\u00a0\u2000-\u200a\u3000]+|[ \t\u00a0\u2000-\u200a\u3000]+\r?\n|(\r?\n){3,}|[ \t\r\n\u00a0\u2000-\u200a\u3000]+$';

-- 文本列：constraints
UPDATE problems
SET constraints = NULLIF(pg_temp.oj_clean_ws(constraints), ''),
    updated_at  = now()
WHERE source = 'lanqiao'
  AND constraints ~ '\ufeff|\r?\n[ \t\u00a0\u2000-\u200a\u3000]+|^[ \t\u00a0\u2000-\u200a\u3000]+|[ \t\u00a0\u2000-\u200a\u3000]+\r?\n|(\r?\n){3,}|[ \t\r\n\u00a0\u2000-\u200a\u3000]+$';

-- hints（jsonb 数组，逐元素清理 body；title 不动；保持原顺序）
UPDATE problems
SET hints = COALESCE((
    SELECT jsonb_agg(
               CASE
                   WHEN e->>'body' IS NOT NULL THEN
                       jsonb_set(e, '{body}',
                                 to_jsonb(pg_temp.oj_clean_ws(e->>'body')))
                   ELSE e
               END
               ORDER BY ord)
    FROM jsonb_array_elements(hints) WITH ORDINALITY AS t(e, ord)
), '[]'::jsonb),
    updated_at = now()
WHERE source = 'lanqiao'
  AND hints IS NOT NULL
  AND jsonb_typeof(hints) = 'array'
  AND EXISTS (SELECT 1 FROM jsonb_array_elements(hints) e
              WHERE e->>'body' ~ '\ufeff|\r?\n[ \t\u00a0\u2000-\u200a\u3000]+|^[ \t\u00a0\u2000-\u200a\u3000]+|[ \t\u00a0\u2000-\u200a\u3000]+\r?\n|(\r?\n){3,}|[ \t\r\n\u00a0\u2000-\u200a\u3000]+$');

-- ── [复检] 事务内确认已无残留；为 0 再 COMMIT，否则 ROLLBACK ───────────
SELECT
    count(*) FILTER (WHERE statement   ~ '\r?\n[ \t\u00a0\u2000-\u200a\u3000]+|^[ \t\u00a0\u2000-\u200a\u3000]+|[ \t\u00a0\u2000-\u200a\u3000]+\r?\n|(\r?\n){3,}|[ \t\r\n\u00a0\u2000-\u200a\u3000]+$') AS bad_statement,
    count(*) FILTER (WHERE constraints ~ '\r?\n[ \t\u00a0\u2000-\u200a\u3000]+|^[ \t\u00a0\u2000-\u200a\u3000]+|[ \t\u00a0\u2000-\u200a\u3000]+\r?\n|(\r?\n){3,}|[ \t\r\n\u00a0\u2000-\u200a\u3000]+$') AS bad_constraints,
    count(*) FILTER (WHERE hints IS NOT NULL
                      AND jsonb_typeof(hints) = 'array'
                      AND EXISTS (SELECT 1 FROM jsonb_array_elements(hints) e
                                  WHERE e->>'body' ~ '\r?\n[ \t\u00a0\u2000-\u200a\u3000]+|^[ \t\u00a0\u2000-\u200a\u3000]+|[ \t\u00a0\u2000-\u200a\u3000]+\r?\n|(\r?\n){3,}|[ \t\r\n\u00a0\u2000-\u200a\u3000]+$')) AS bad_hints
FROM problems
WHERE source = 'lanqiao';

-- 确认无误（三个 bad_* 都为 0）：
COMMIT;
-- 有问题：
-- ROLLBACK;

-- ── [回滚]（如需还原到 v1 之前的最初状态，用 v1 备份表）────────────────
-- UPDATE problems p
-- SET statement   = b.statement,
--     constraints = b.constraints,
--     hints       = b.hints
-- FROM problems_whitespace_backup_20260829 b
-- WHERE p.id = b.id;
