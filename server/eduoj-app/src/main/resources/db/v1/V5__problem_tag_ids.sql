-- 题目标签改存 id 关联（方案B）：problems.tag_ids（标签 id 数组）取代 problems.tags（名字数组）
-- 好处：标签重命名后题目自动跟随新名；审核状态按 id 关联稳定可查

-- 1) 加列
ALTER TABLE problems ADD COLUMN IF NOT EXISTS tag_ids jsonb;

-- 2) 孤儿标签（题目里有、库里没有的名字）先入库 pending，避免回填丢失（可被超管审核）
INSERT INTO tags (name, status, created_by, created_at)
SELECT DISTINCT t.value, 'pending', 1, now()
FROM problems p, jsonb_array_elements_text(p.tags) t
WHERE t.value IS NOT NULL AND trim(t.value) <> ''
  AND NOT EXISTS (SELECT 1 FROM tags x WHERE x.name = t.value);

-- 3) 回填 tag_ids（名字 → id 映射，保留库中所有状态：approved/pending/rejected）
UPDATE problems p
SET tag_ids = sub.ids
FROM (
  SELECT p2.id AS pid, jsonb_agg(t2.id ORDER BY t2.id) AS ids
  FROM problems p2, jsonb_array_elements_text(p2.tags) t
  JOIN tags t2 ON t2.name = t.value
  WHERE p2.tags IS NOT NULL AND jsonb_array_length(p2.tags) > 0
  GROUP BY p2.id
) sub
WHERE p.id = sub.pid;

-- 4) 移除旧名字列
ALTER TABLE problems DROP COLUMN IF EXISTS tags;
