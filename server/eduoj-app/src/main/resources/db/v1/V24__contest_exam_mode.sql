ALTER TABLE contests
    ADD COLUMN IF NOT EXISTS exam_mode BOOLEAN NOT NULL DEFAULT FALSE;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'contests' AND column_name = 'anti_cheat_config'
    ) THEN
        UPDATE contests
        SET exam_mode = TRUE
        WHERE NOT exam_mode
          AND EXISTS (
              SELECT 1
              FROM jsonb_each_text(COALESCE(anti_cheat_config, '{}'::jsonb)) AS config(key, value)
              WHERE lower(config.value) = 'true'
          );
    END IF;
END $$;

ALTER TABLE contests
    DROP COLUMN IF EXISTS anti_cheat_config;

CREATE TABLE IF NOT EXISTS contest_exam_sessions (
    id                 VARCHAR(32) PRIMARY KEY,
    contest_id         VARCHAR(32) NOT NULL REFERENCES contests(id) ON DELETE CASCADE,
    user_id            BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status             VARCHAR(16) NOT NULL,
    entered_at         TIMESTAMPTZ NOT NULL,
    last_seen_at       TIMESTAMPTZ NOT NULL,
    current_problem_id INTEGER,
    ended_at           TIMESTAMPTZ,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uk_contest_exam_sessions_contest_user UNIQUE (contest_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_contest_exam_sessions_contest_status
    ON contest_exam_sessions(contest_id, status, last_seen_at DESC);

CREATE TABLE IF NOT EXISTS contest_exam_clients (
    id                 VARCHAR(32) PRIMARY KEY,
    session_id         VARCHAR(32) NOT NULL REFERENCES contest_exam_sessions(id) ON DELETE CASCADE,
    client_instance_id VARCHAR(64) NOT NULL,
    first_seen_at      TIMESTAMPTZ NOT NULL,
    last_seen_at       TIMESTAMPTZ NOT NULL,
    user_agent         TEXT,
    browser_name       VARCHAR(64),
    os_name            VARCHAR(64),
    device_type        VARCHAR(32),
    timezone           VARCHAR(64),
    language           VARCHAR(32),
    screen_width       INTEGER,
    screen_height      INTEGER,
    latest_ip_hash     VARCHAR(128),
    latest_ip_prefix   VARCHAR(128),
    latest_ip_masked   VARCHAR(128),
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uk_contest_exam_clients_session_instance UNIQUE (session_id, client_instance_id)
);

CREATE INDEX IF NOT EXISTS idx_contest_exam_clients_session_seen
    ON contest_exam_clients(session_id, last_seen_at DESC);

CREATE TABLE IF NOT EXISTS contest_exam_events (
    id             VARCHAR(32) PRIMARY KEY,
    session_id     VARCHAR(32) NOT NULL REFERENCES contest_exam_sessions(id) ON DELETE CASCADE,
    contest_id     VARCHAR(32) NOT NULL REFERENCES contests(id) ON DELETE CASCADE,
    user_id        BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    event_type     VARCHAR(48) NOT NULL,
    problem_id     INTEGER,
    client_time    TIMESTAMPTZ,
    received_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    detail_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    client_event_id VARCHAR(64),
    CONSTRAINT uk_contest_exam_events_client_event UNIQUE (session_id, client_event_id)
);

CREATE INDEX IF NOT EXISTS idx_contest_exam_events_contest_received
    ON contest_exam_events(contest_id, received_at DESC);
