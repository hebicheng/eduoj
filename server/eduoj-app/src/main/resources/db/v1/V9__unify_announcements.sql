-- 统一公告表（docs/20）：课程/比赛公告收编进 announcements（scope 区分），删除各模块旧表。
-- 1) target_id 改 VARCHAR(64)：统一表原为 BIGINT，容纳不了比赛字符串 id（ct-xxx）
ALTER TABLE announcements ALTER COLUMN target_id TYPE VARCHAR(64) USING target_id::text;

-- 2) 课程公告迁入统一表（scope=course；标题超长截断保护）
INSERT INTO announcements (scope, target_id, title, content_md, pinned, hidden, author_id, created_at, updated_at)
SELECT 'course', course_id::text, left(title, 128), content_md, pinned, hidden, author_id, created_at, COALESCE(updated_at, created_at)
FROM course_announcements;

-- 3) 比赛公告迁入统一表（scope=contest）
INSERT INTO announcements (scope, target_id, title, content_md, pinned, hidden, author_id, created_at, updated_at)
SELECT 'contest', contest_id, left(title, 128), content_md, pinned, hidden, author_id, created_at, COALESCE(updated_at, created_at)
FROM contest_announcements;

-- 4) 删除旧表（数据已迁移）
DROP TABLE IF EXISTS course_announcements;
DROP TABLE IF EXISTS contest_announcements;
