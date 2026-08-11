-- 用户收藏（题目/课程/比赛 通用表）
CREATE TABLE IF NOT EXISTS user_favorites (
    id          BIGSERIAL PRIMARY KEY,
    user_id     BIGINT      NOT NULL,
    target_type VARCHAR(16) NOT NULL,              -- problem | course | contest
    target_id   VARCHAR(64) NOT NULL,              -- 题/课程数字 id、比赛 'ct-xxx'
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_user_favorites UNIQUE (user_id, target_type, target_id)
);

CREATE INDEX IF NOT EXISTS idx_user_favorites_user
    ON user_favorites (user_id, target_type, created_at DESC);
