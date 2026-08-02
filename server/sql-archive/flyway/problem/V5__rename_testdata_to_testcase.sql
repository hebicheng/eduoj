-- 统一测试数据口径为 testcase；历史 V2/V3 已建库用列重命名兼容。
ALTER TABLE problems RENAME COLUMN testdata_version TO testcase_version;
ALTER TABLE submissions RENAME COLUMN testdata_version TO testcase_version;
