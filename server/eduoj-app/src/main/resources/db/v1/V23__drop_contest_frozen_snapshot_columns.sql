ALTER TABLE contest_standing_meta
    DROP COLUMN IF EXISTS frozen_snapshot_json;

ALTER TABLE contest_standing_meta
    DROP COLUMN IF EXISTS frozen_snapshot_with_virtual_json;
