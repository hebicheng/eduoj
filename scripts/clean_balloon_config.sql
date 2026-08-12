-- 清理比赛气球配置（competitive_config.balloon）
-- 背景：气球颜色配置 key 已从「题号 label」改为「题目 ID」，历史 label-key 配置无法再被读取，
--       需清空后重新在「比赛 → 工具 tab → 配置」里为每道题绑定颜色。
-- 仅删除 balloon 子配置，不影响 competitive_config 其他内容（如封榜 freeze 等）。
-- 开发/测试环境执行；执行后无需回滚。

UPDATE contests
SET competitive_config = competitive_config - 'balloon'
WHERE competitive_config ? 'balloon';

-- 验证：应返回 0 行
-- SELECT id, title FROM contests WHERE competitive_config ? 'balloon';
