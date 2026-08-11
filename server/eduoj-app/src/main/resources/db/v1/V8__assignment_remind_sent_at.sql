-- 作业/考试截止提醒去重标记：首次进入提醒窗口（截止前 N 小时）发送后落时间戳，避免定时任务重复推送
ALTER TABLE assignments ADD COLUMN IF NOT EXISTS remind_sent_at TIMESTAMPTZ;
