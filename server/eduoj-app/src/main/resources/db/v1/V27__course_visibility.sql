-- V27 课程加入模型对齐比赛引擎两档：
--   public  → 任何用户可直接加入（等价比赛公开，无口令）
--   private → 凭加课码 join_code 加入（等价比赛口令，加课码即口令）
ALTER TABLE courses ADD COLUMN IF NOT EXISTS visibility VARCHAR(16) NOT NULL DEFAULT 'private';
