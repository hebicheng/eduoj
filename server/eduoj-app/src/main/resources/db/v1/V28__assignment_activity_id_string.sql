-- V28 作业/考试活动引用比赛引擎活动 id（比赛 id 为字符串，如 ct-xxx）
ALTER TABLE assignments ALTER COLUMN activity_id TYPE VARCHAR(64);
