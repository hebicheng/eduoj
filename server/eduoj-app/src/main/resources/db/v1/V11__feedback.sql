CREATE TABLE feedback (
    id bigserial PRIMARY KEY,
    user_id bigint NOT NULL REFERENCES users(id),
    description text NOT NULL CHECK (length(description) BETWEEN 1 AND 2000),
    status varchar(16) NOT NULL DEFAULT 'open' CHECK (status IN ('open','processing','resolved')),
    reply text NOT NULL DEFAULT '' CHECK (length(reply) <= 2000),
    handled_by bigint REFERENCES users(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX feedback_user_id_idx ON feedback (user_id, id DESC);
CREATE TABLE feedback_images (
    feedback_id bigint NOT NULL REFERENCES feedback(id) ON DELETE CASCADE,
    position smallint NOT NULL CHECK (position BETWEEN 0 AND 5),
    filename varchar(64) NOT NULL UNIQUE,
    content_type varchar(32) NOT NULL,
    PRIMARY KEY (feedback_id, position)
);
