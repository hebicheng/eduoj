-- IOI 已并入 OI；保留一次性数据迁移，运行时仅使用 OI / oiScoring。
UPDATE contests
SET format = 'OI'
WHERE UPPER(format) = 'IOI';

UPDATE contests
SET competitive_config = (competitive_config - 'ioiScoring')
    || jsonb_build_object('oiScoring', COALESCE(competitive_config -> 'oiScoring', competitive_config -> 'ioiScoring'))
WHERE competitive_config ? 'ioiScoring';

UPDATE problems
SET practice_mode = 'oi'
WHERE LOWER(practice_mode) = 'ioi';

-- ACM 同分排序新增“最后 AC 时刻”；旧物化行缺少该字段，部署后按需重建。
DELETE FROM contest_standing_rows;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'chk_contest_standing_meta_frozen_at'
          AND conrelid = 'contest_standing_meta'::regclass
    ) THEN
        ALTER TABLE contest_standing_meta
            ADD CONSTRAINT chk_contest_standing_meta_frozen_at
            CHECK (NOT frozen OR freeze_at IS NOT NULL) NOT VALID;
    END IF;
END $$;
