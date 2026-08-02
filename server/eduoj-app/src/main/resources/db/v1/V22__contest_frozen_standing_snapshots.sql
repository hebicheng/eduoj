ALTER TABLE contest_standing_meta
    ADD COLUMN IF NOT EXISTS frozen_snapshot_json TEXT;

ALTER TABLE contest_standing_meta
    ADD COLUMN IF NOT EXISTS frozen_snapshot_with_virtual_json TEXT;
