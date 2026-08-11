-- ============================================================================
-- 已有数据库 Flyway 基线重置脚本（仅在「已有表结构和数据的数据库」升级时执行）
-- ============================================================================
-- 背景：迁移已合成为单一 V1__init_schema.sql（V2~V13 增量并入并删除）。
--       已有数据库的 flyway_schema_history 仍保留着 V1~V13 的旧记录，
--       不清理会导致 Flyway 启动时检测到「应用过但本地已删除」的迁移而报错。
--
-- 本脚本只操作 flyway_schema_history 元数据，不动任何业务表和数据。
-- 执行后 Flyway 认为当前数据库已是「V1」，启动即通过，后续新迁移从 V2 开始。
--
-- ⚠️ 使用前提：
--   1. 仅对「已经跑过旧迁移、有表结构和数据」的数据库执行一次；
--   2. 全新空数据库【不需要】执行本脚本——启动应用时 Flyway 会自动执行 V1 并建表；
--   3. 执行前请确认应用当前没有正在运行（避免与 Flyway 并发操作 history 表）。
--
-- 执行方式（在目标数据库执行）：
--   psql "$DATABASE_URL" -f scripts/reset_flyway_baseline.sql
-- ============================================================================

DELETE FROM flyway_schema_history;

INSERT INTO flyway_schema_history
    (installed_rank, version, description, type, script, checksum,
     installed_by, installed_on, execution_time, success)
VALUES
    (1, '1', '<< Flyway Baseline >>', 'BASELINE', '<< Flyway Baseline >>', NULL,
     current_user, now(), 0, TRUE);
