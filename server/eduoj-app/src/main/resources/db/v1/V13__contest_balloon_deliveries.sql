-- ACM 赛制发气球：气球发放确认状态表。
-- 设计要点：
-- 1. 只存「确认状态」，首次 AC 列表由服务端实时聚合（rejudge / 删题 / 封榜自然跟随，无脏数据）。
-- 2. 唯一约束 (contest_id, user_id, problem_label)：每人每题只发一个气球，重复 AC 不重复登记。
-- 3. 题目气球颜色配置存 contests.competitive_config.balloon（colors + showOnBoard），本表不冗余颜色。
CREATE TABLE IF NOT EXISTS contest_balloon_deliveries (
    id            bigserial PRIMARY KEY,
    contest_id    varchar(32) NOT NULL,
    user_id       bigint NOT NULL,
    problem_label varchar(8) NOT NULL,
    confirmed     boolean NOT NULL DEFAULT FALSE,
    confirmed_by  bigint,
    confirmed_at  timestamptz,
    created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_contest_balloon_uk ON contest_balloon_deliveries (contest_id, user_id, problem_label);
CREATE INDEX IF NOT EXISTS idx_contest_balloon_contest ON contest_balloon_deliveries (contest_id);
