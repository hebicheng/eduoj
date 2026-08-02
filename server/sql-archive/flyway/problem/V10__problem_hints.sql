-- Move hints out of judgeConfig JSON into a dedicated problems.hints column.
-- This keeps judgeConfig focused on runtime judge parameters while hints are
-- pure display metadata.

ALTER TABLE problems ADD COLUMN IF NOT EXISTS hints JSONB DEFAULT NULL;

-- Migrate existing hints from judgeConfig to the new column.
UPDATE problems SET hints = judge_config->'hints' WHERE judge_config ? 'hints';

-- Remove hints from judgeConfig JSON.
UPDATE problems SET judge_config = judge_config - 'hints' WHERE judge_config ? 'hints';
