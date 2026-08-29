-- =====================================================================
-- 修复所有题目 hints 里的 markdown 表格渲染问题：
--   GFM 表格的行之间必须是单个换行 \n；行间出现空行（\n\n 等）会把表格
--   切断成多个段落，导致整张表渲染不出来。
--   本脚本只在「表格行之间」把空行压缩成单换行；普通段落之间的空行保留。
--
-- 作用范围：problems.hints（jsonb 数组，逐元素处理 body），全部题目，不限 source。
--   * title 不动、顺序不动
--   * statement / constraints 不动（如需要，见文件末尾注释）
--   * samples 照旧严禁碰
--
-- 判定「表格行」：行首（允许空白缩进）以 | 开头且同行内还有 | 的行。
--   表格行 + 空行(可多个/含空格) + 表格行  →  表格行 + 单换行 + 表格行
--
-- 用法：psql -f 执行；先看预检/复检数字，确认后再放开 COMMIT（默认 ROLLBACK）。
-- =====================================================================

-- ── [会话级函数] 循环压缩表格行间空行（正则无前瞻，需多轮收敛）──────────
CREATE OR REPLACE FUNCTION pg_temp.oj_fix_md_tables(v text) RETURNS text AS $$
DECLARE
    pat text := '([ \t]*\|[^\n]*\|[ \t]*)\n[ \t]*\n+([ \t]*\|[^\n]*)';
    guard int := 0;
BEGIN
    IF v IS NULL THEN RETURN v; END IF;
    -- 每一轮把所有「表格行-空行-表格行」接缝压缩一处；交替接缝需多轮，直至无匹配
    WHILE v ~ pat AND guard < 50 LOOP
        v := regexp_replace(v, pat, E'\\1\n\\2', 'g');
        guard := guard + 1;
    END LOOP;
    RETURN v;
END;
$$ LANGUAGE plpgsql IMMUTABLE;

-- ── [预检] 受影响题目数（不改数据）────────────────────────────────────
SELECT count(*) AS broken_hint_problems,
       count(*) FILTER (WHERE source = 'lanqiao') AS of_lanqiao,
       count(*) FILTER (WHERE source = 'Luogu')   AS of_luogu
FROM problems
WHERE hints IS NOT NULL
  AND jsonb_typeof(hints) = 'array'
  AND EXISTS (SELECT 1 FROM jsonb_array_elements(hints) e
              WHERE e->>'body' ~ '([ \t]*\|[^\n]*\|[ \t]*)\n[ \t]*\n+[ \t]*\|');

-- 抽看某题修复前后对比（把 123 换成实际题目 id）：
-- SELECT id,
--        (SELECT e->>'body' FROM jsonb_array_elements(hints) e LIMIT 1) AS before,
--        (SELECT pg_temp.oj_fix_md_tables(e->>'body') FROM jsonb_array_elements(hints) e LIMIT 1) AS after
-- FROM problems WHERE id = 123;

-- ── [执行] 备份 + 更新（默认 ROLLBACK，确认后放开 COMMIT）──────────────
BEGIN;

CREATE TABLE IF NOT EXISTS problems_hints_table_backup_20260829 AS
SELECT id, title, source, hints, now() AS backed_up_at
FROM problems
WHERE hints IS NOT NULL
  AND jsonb_typeof(hints) = 'array'
  AND EXISTS (SELECT 1 FROM jsonb_array_elements(hints) e
              WHERE e->>'body' ~ '([ \t]*\|[^\n]*\|[ \t]*)\n[ \t]*\n+[ \t]*\|');

UPDATE problems
SET hints = (
        SELECT jsonb_agg(
                   CASE WHEN e->>'body' IS NOT NULL
                        THEN jsonb_set(e, '{body}', to_jsonb(pg_temp.oj_fix_md_tables(e->>'body')))
                        ELSE e END
                   ORDER BY ord)
        FROM jsonb_array_elements(hints) WITH ORDINALITY AS t(e, ord)
    ),
    updated_at = now()
WHERE hints IS NOT NULL
  AND jsonb_typeof(hints) = 'array'
  AND EXISTS (SELECT 1 FROM jsonb_array_elements(hints) e
              WHERE e->>'body' ~ '([ \t]*\|[^\n]*\|[ \t]*)\n[ \t]*\n+[ \t]*\|');

-- ── [复检] 事务内应为 0，再 COMMIT ────────────────────────────────────
SELECT count(*) AS still_broken
FROM problems
WHERE hints IS NOT NULL
  AND jsonb_typeof(hints) = 'array'
  AND EXISTS (SELECT 1 FROM jsonb_array_elements(hints) e
              WHERE e->>'body' ~ '([ \t]*\|[^\n]*\|[ \t]*)\n[ \t]*\n+[ \t]*\|');

-- 确认 still_broken = 0：
COMMIT;
-- 有问题：
-- ROLLBACK;

-- ── [回滚]（整体还原本轮涉及题目的 hints）────────────────────────────
-- UPDATE problems p
-- SET hints = b.hints
-- FROM problems_hints_table_backup_20260829 b
-- WHERE p.id = b.id;

-- ── [可选] statement / constraints 里同样的表格问题如需一并修复，
--    把上面 UPDATE 改为对文本列赋值 pg_temp.oj_fix_md_tables(statement) 即可。