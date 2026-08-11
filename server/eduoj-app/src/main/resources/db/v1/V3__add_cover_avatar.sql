-- V3: 对象存储相关字段（课程封面 / 用户头像 / 课程封面池）
-- 课程封面
ALTER TABLE courses ADD COLUMN IF NOT EXISTS cover_url VARCHAR(512);
-- 用户头像
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url VARCHAR(512);
-- 课程封面池（全站共享：上传过的封面记录，任何课程可选）
CREATE TABLE IF NOT EXISTS course_covers (
    id          BIGSERIAL PRIMARY KEY,
    url         VARCHAR(512) NOT NULL,
    uploader_id BIGINT       NOT NULL,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_course_covers_created_at ON course_covers (created_at DESC);
