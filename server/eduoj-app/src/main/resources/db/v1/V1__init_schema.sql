-- EduOJ 合并基线 V1（2026-08-11 合成）
-- 由 pg_dump 数据库最终结构生成：全部表/序列/索引/约束 + 出厂种子账号。
-- 已合并历史迁移（旧 V1~V19、V20~V35、R__platform_schema 及 V2~V13 增量）为单一基线。
-- 说明：
--   1) 应用启动后由 Flyway 执行本文件，flyway_schema_history 仅记录 V1 一条。
--   2) 种子账号 4 个（super/admin01/teacher01/2023012045），密码哈希沿用现有 Argon2id 值。
--   3) 业务数据全清空，仅保留下列种子账号。
--   4) 已有数据库升级：先执行 scripts/reset_flyway_baseline.sql（清 history 并基线到 V1）再启动；
--      全新数据库无需任何处理，启动自动建表。

CREATE TABLE assignments (
    id bigint NOT NULL,
    course_id bigint NOT NULL,
    type character varying(16) NOT NULL,
    title character varying(120) NOT NULL,
    description text,
    status character varying(16) DEFAULT 'draft'::character varying NOT NULL,
    starts_at timestamp with time zone,
    ends_at timestamp with time zone,
    activity_id character varying(64),
    created_by bigint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    allow_late boolean DEFAULT true NOT NULL,
    max_submissions integer,
    hidden boolean DEFAULT false NOT NULL,
    remind_sent_at timestamp with time zone
);

CREATE SEQUENCE assignments_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE assignments_id_seq OWNED BY assignments.id;

CREATE TABLE comments (
    id character varying(32) NOT NULL,
    parent_type character varying(16) NOT NULL,
    parent_id character varying(32) NOT NULL,
    author_id bigint NOT NULL,
    content_markdown text DEFAULT ''::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    discussion_id character varying(32)
);

CREATE TABLE contest_audit_logs (
    id character varying(32) NOT NULL,
    contest_id character varying(32) NOT NULL,
    actor_id bigint,
    action character varying(48) NOT NULL,
    detail_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE contest_clarifications (
    id character varying(32) NOT NULL,
    contest_id character varying(32) NOT NULL,
    author_id bigint NOT NULL,
    problem_label character varying(8),
    title character varying(200) NOT NULL,
    content_md text DEFAULT ''::text NOT NULL,
    reply_md text,
    reply_author_id bigint,
    replied_at timestamp with time zone,
    status character varying(16) DEFAULT 'open'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    hidden boolean DEFAULT false NOT NULL
);

CREATE TABLE contest_exam_clients (
    id character varying(32) NOT NULL,
    session_id character varying(32) NOT NULL,
    client_instance_id character varying(64) NOT NULL,
    first_seen_at timestamp with time zone NOT NULL,
    last_seen_at timestamp with time zone NOT NULL,
    user_agent text,
    browser_name character varying(64),
    os_name character varying(64),
    device_type character varying(32),
    timezone character varying(64),
    language character varying(32),
    screen_width integer,
    screen_height integer,
    latest_ip_hash character varying(128),
    latest_ip_prefix character varying(128),
    latest_ip_masked character varying(128),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE contest_exam_events (
    id character varying(32) NOT NULL,
    session_id character varying(32) NOT NULL,
    contest_id character varying(32) NOT NULL,
    user_id bigint NOT NULL,
    event_type character varying(48) NOT NULL,
    problem_id integer,
    client_time timestamp with time zone,
    received_at timestamp with time zone DEFAULT now() NOT NULL,
    detail_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    client_event_id character varying(64)
);

CREATE TABLE contest_exam_sessions (
    id character varying(32) NOT NULL,
    contest_id character varying(32) NOT NULL,
    user_id bigint NOT NULL,
    status character varying(16) NOT NULL,
    entered_at timestamp with time zone NOT NULL,
    last_seen_at timestamp with time zone NOT NULL,
    current_problem_id integer,
    ended_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE contest_registrations (
    id bigint NOT NULL,
    contest_id character varying(32) NOT NULL,
    user_id bigint NOT NULL,
    virtual boolean DEFAULT false NOT NULL,
    registered_at timestamp with time zone DEFAULT now() NOT NULL,
    virtual_start_at timestamp with time zone,
    virtual_end_at timestamp with time zone
);

CREATE SEQUENCE contest_registrations_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE contest_registrations_id_seq OWNED BY contest_registrations.id;

CREATE TABLE contest_standing_meta (
    contest_id character varying(32) NOT NULL,
    frozen boolean DEFAULT false NOT NULL,
    freeze_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    recompute_note character varying(255)
);

CREATE TABLE contest_standing_rows (
    contest_id character varying(32) NOT NULL,
    user_id bigint NOT NULL,
    virtual boolean DEFAULT false NOT NULL,
    rank_no integer,
    solved integer DEFAULT 0 NOT NULL,
    penalty integer DEFAULT 0 NOT NULL,
    total_score integer DEFAULT 0 NOT NULL,
    score_time_ms bigint,
    cells_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE contests (
    id character varying(32) NOT NULL,
    slug character varying(64),
    title character varying(255) NOT NULL,
    description text DEFAULT ''::text NOT NULL,
    tagline character varying(255),
    difficulty_level integer,
    difficulty_text character varying(64),
    creator_id bigint NOT NULL,
    lifecycle_status character varying(16) DEFAULT 'draft'::character varying NOT NULL,
    format character varying(16) DEFAULT 'ACM'::character varying NOT NULL,
    visibility character varying(16) DEFAULT 'public'::character varying NOT NULL,
    password character varying(128),
    start_at timestamp with time zone NOT NULL,
    end_at timestamp with time zone NOT NULL,
    allow_virtual boolean DEFAULT true NOT NULL,
    rated boolean DEFAULT false NOT NULL,
    participants integer DEFAULT 0 NOT NULL,
    frozen boolean DEFAULT false NOT NULL,
    competitive_config jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    exam_mode boolean DEFAULT false NOT NULL,
    origin character varying(16),
    pinned boolean DEFAULT false
);

CREATE TABLE context_problems (
    id character varying(64) NOT NULL,
    context_type character varying(16) NOT NULL,
    context_id character varying(32) NOT NULL,
    problem_id integer NOT NULL,
    label character varying(16) NOT NULL,
    alias_title character varying(255),
    score integer,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    weight integer,
    snapshot_problem_version integer,
    snapshot_testcase_version integer,
    created_by bigint,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    released boolean DEFAULT false NOT NULL
);

CREATE TABLE course_members (
    id bigint NOT NULL,
    course_id bigint NOT NULL,
    user_id bigint NOT NULL,
    role character varying(16) DEFAULT 'student'::character varying NOT NULL,
    joined_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE SEQUENCE course_members_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE course_members_id_seq OWNED BY course_members.id;

CREATE TABLE courses (
    id bigint NOT NULL,
    name character varying(120) NOT NULL,
    description text,
    join_code character varying(16) NOT NULL,
    status character varying(16) DEFAULT 'draft'::character varying NOT NULL,
    owner_id bigint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    visibility character varying(16) DEFAULT 'private'::character varying NOT NULL,
    brief text,
    hidden boolean DEFAULT false NOT NULL,
    cover_url character varying(512)
);

CREATE SEQUENCE courses_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE courses_id_seq OWNED BY courses.id;

CREATE TABLE discussion_votes (
    discussion_id character varying(32) NOT NULL,
    user_id bigint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE discussions (
    id character varying(32) NOT NULL,
    problem_id integer NOT NULL,
    author_id bigint NOT NULL,
    title character varying(140) NOT NULL,
    content_markdown text DEFAULT ''::text NOT NULL,
    upvote_count integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    status character varying(12) DEFAULT 'active'::character varying NOT NULL
);

CREATE TABLE drafts (
    id bigint NOT NULL,
    user_id bigint NOT NULL,
    problem_id integer NOT NULL,
    context_type character varying(16) DEFAULT 'public'::character varying NOT NULL,
    context_id character varying(32),
    language character varying(16) DEFAULT 'cpp17'::character varying NOT NULL,
    code text DEFAULT ''::text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE SEQUENCE drafts_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE drafts_id_seq OWNED BY drafts.id;

CREATE TABLE judge_tasks (
    id character varying(32) NOT NULL,
    submission_id character varying(32),
    priority integer DEFAULT 2 NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    enqueued_at timestamp with time zone DEFAULT now() NOT NULL,
    started_at timestamp with time zone,
    node_id character varying(32),
    run_kind character varying(8) DEFAULT 'submit'::character varying NOT NULL,
    testcase_version integer DEFAULT 1 NOT NULL
);

CREATE TABLE notifications (
    id bigint NOT NULL,
    user_id bigint NOT NULL,
    type character varying(32) NOT NULL,
    title character varying(128) NOT NULL,
    content text,
    link character varying(256),
    biz_type character varying(32),
    biz_id character varying(64),
    actor_id bigint,
    read_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE SEQUENCE notifications_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE notifications_id_seq OWNED BY notifications.id;

CREATE TABLE problem_testcase (
    id character varying(64) NOT NULL,
    uploaded_by bigint,
    case_count integer DEFAULT 0 NOT NULL,
    total_bytes bigint DEFAULT 0 NOT NULL,
    mate_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    bound_problem_id integer,
    uploaded_at timestamp with time zone DEFAULT now() NOT NULL,
    synced_at timestamp with time zone
);

CREATE TABLE problems (
    id integer NOT NULL,
    display_index character varying(16) DEFAULT ''::character varying,
    title character varying(255) NOT NULL,
    type character varying(16) DEFAULT 'program'::character varying NOT NULL,
    difficulty character varying(8) DEFAULT 'easy'::character varying NOT NULL,
    status character varying(16) DEFAULT 'draft'::character varying NOT NULL,
    visibility character varying(16) DEFAULT 'private'::character varying NOT NULL,
    owner_type character varying(16) DEFAULT 'platform'::character varying NOT NULL,
    creator_id bigint,
    course_id character varying(32),
    tag_ids jsonb,
    knowledge_tag character varying(64),
    source character varying(64),
    practice_mode character varying(8) DEFAULT 'acm'::character varying NOT NULL,
    statement text,
    input_description text,
    output_description text,
    sample_input text,
    sample_output text,
    time_limit_ms integer DEFAULT 1000 NOT NULL,
    memory_limit_mb integer DEFAULT 256 NOT NULL,
    testcase_version integer DEFAULT 1 NOT NULL,
    judge_config jsonb,
    submission_count integer DEFAULT 0 NOT NULL,
    accepted_count integer DEFAULT 0 NOT NULL,
    reference_count integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    testcase_id character varying(64),
    samples jsonb DEFAULT '[]'::jsonb NOT NULL,
    constraints text,
    blank_score integer DEFAULT 100 NOT NULL,
    hints jsonb,
    rejudge_version integer DEFAULT 0 NOT NULL,
    kind character varying(16) DEFAULT 'asset'::character varying NOT NULL,
    asset_scope character varying(16),
    origin_problem_id integer,
    source_context_type character varying(16),
    source_context_id character varying(32),
    owner_id bigint,
    review_status character varying(16) DEFAULT 'none'::character varying NOT NULL
);

ALTER TABLE problems ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME problems_id_seq
    START WITH 1000
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE rating_records (
    id character varying(32) NOT NULL,
    user_id bigint NOT NULL,
    contest_id character varying(32) NOT NULL,
    rating_before integer NOT NULL,
    rating_after integer NOT NULL,
    delta integer NOT NULL,
    rank_in_contest integer,
    settled_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE reports (
    id character varying(32) NOT NULL,
    target_type character varying(16) NOT NULL,
    target_id character varying(32) NOT NULL,
    reporter_id bigint NOT NULL,
    reason character varying(500) NOT NULL,
    status character varying(12) DEFAULT 'pending'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE role_templates (
    role character varying(16) NOT NULL,
    capabilities jsonb NOT NULL,
    updated_by bigint,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE solutions (
    id character varying(32) NOT NULL,
    problem_id integer NOT NULL,
    author_id bigint NOT NULL,
    content_markdown text DEFAULT ''::text NOT NULL,
    language character varying(16),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE submissions (
    id character varying(32) NOT NULL,
    user_id bigint NOT NULL,
    problem_id integer NOT NULL,
    context_type character varying(16) DEFAULT 'public'::character varying NOT NULL,
    context_id character varying(32),
    language character varying(16),
    code text,
    code_length integer DEFAULT 0 NOT NULL,
    answer text,
    verdict character varying(16) DEFAULT 'PENDING'::character varying NOT NULL,
    score integer DEFAULT 0 NOT NULL,
    time_ms integer,
    memory_kb integer,
    judge_status character varying(16) DEFAULT 'queued'::character varying NOT NULL,
    compile_output text,
    testcase_version integer DEFAULT 1 NOT NULL,
    judge_node_id character varying(32),
    rejudged_from character varying(32),
    ip character varying(45) DEFAULT '0.0.0.0'::character varying NOT NULL,
    submitted_at timestamp with time zone DEFAULT now() NOT NULL,
    judged_at timestamp with time zone,
    testcase_results jsonb,
    rejudge_run_kind character varying(8) DEFAULT 'submit'::character varying,
    contest_run_kind character varying(16),
    contest_score_eligible boolean,
    late boolean DEFAULT false NOT NULL
);

CREATE TABLE testcase_results (
    id bigint NOT NULL,
    submission_id character varying(32) NOT NULL,
    testcase_index integer NOT NULL,
    verdict character varying(16) DEFAULT 'PENDING'::character varying NOT NULL,
    score integer DEFAULT 0 NOT NULL,
    time_ms integer,
    memory_kb integer,
    input text,
    expected_output text,
    user_output text
);

CREATE SEQUENCE testcase_results_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE testcase_results_id_seq OWNED BY testcase_results.id;

CREATE TABLE users (
    id bigint NOT NULL,
    username character varying(64) NOT NULL,
    handle character varying(32),
    real_name character varying(64) NOT NULL,
    avatar_text character varying(8) DEFAULT ''::character varying NOT NULL,
    avatar_url character varying(512),
    email character varying(128),
    student_no character varying(64),
    class_name character varying(64),
    department character varying(64),
    roles jsonb DEFAULT '["USER"]'::jsonb NOT NULL,
    extra_grants jsonb DEFAULT '[]'::jsonb NOT NULL,
    status character varying(16) DEFAULT 'active'::character varying NOT NULL,
    password_hash character varying(256) NOT NULL,
    rating integer DEFAULT 1500 NOT NULL,
    solved integer DEFAULT 0 NOT NULL,
    submissions integer DEFAULT 0 NOT NULL,
    two_factor_enabled boolean DEFAULT false NOT NULL,
    two_factor_secret character varying(64),
    disabled_reason character varying(255),
    registered_at timestamp with time zone DEFAULT now() NOT NULL,
    last_login_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE SEQUENCE users_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE users_id_seq OWNED BY users.id;

-- ============ 以下为合成基线新增表（吸收原 V3/V4/V6/V11/V12/V13） ============

-- 课程封面池（全站共享：上传过的封面记录，任何课程可选）
CREATE TABLE course_covers (
    id          BIGSERIAL PRIMARY KEY,
    url         VARCHAR(512) NOT NULL,
    uploader_id BIGINT       NOT NULL,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_course_covers_created_at ON course_covers (created_at DESC);

-- 标签库（全局唯一；pending=待审核 / approved=已通过 / rejected=已驳回）
CREATE TABLE tags (
    id          BIGSERIAL PRIMARY KEY,
    name        VARCHAR(64) NOT NULL,
    status      VARCHAR(16) NOT NULL DEFAULT 'pending',
    created_by  BIGINT      NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    reviewed_by BIGINT,
    reviewed_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS uk_tags_name ON tags (name);
CREATE INDEX IF NOT EXISTS idx_tags_status ON tags (status);

-- 统一公告表（系统/课程/比赛公告收编，scope 区分）
CREATE TABLE announcements (
    id          BIGSERIAL PRIMARY KEY,
    scope       VARCHAR(16) NOT NULL DEFAULT 'system',  -- system | course | contest
    target_id   VARCHAR(64),                            -- scope=course/contest 时的活动 id
    title       VARCHAR(128) NOT NULL,
    content_md  TEXT,
    pinned      BOOLEAN NOT NULL DEFAULT FALSE,
    hidden      BOOLEAN NOT NULL DEFAULT FALSE,
    author_id   BIGINT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_ann_scope ON announcements (scope, target_id, created_at DESC);

-- 用户收藏（题目/课程/比赛 通用表）
CREATE TABLE user_favorites (
    id          BIGSERIAL PRIMARY KEY,
    user_id     BIGINT      NOT NULL,
    target_type VARCHAR(16) NOT NULL,              -- problem | course | contest
    target_id   VARCHAR(64) NOT NULL,              -- 题/课程数字 id、比赛 'ct-xxx'
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_user_favorites UNIQUE (user_id, target_type, target_id)
);
CREATE INDEX IF NOT EXISTS idx_user_favorites_user
    ON user_favorites (user_id, target_type, created_at DESC);

-- 系统设置：平台配置按分组 key 存 jsonb（site / account / security / mail）
CREATE TABLE system_configs (
    key        varchar(32) PRIMARY KEY,
    value      jsonb NOT NULL,
    updated_by bigint,
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- 通用审计日志（系统配置变更、危险操作等）
CREATE TABLE audit_logs (
    id          bigserial PRIMARY KEY,
    actor_id    bigint,
    actor_role  varchar(16),
    action      varchar(64) NOT NULL,
    object_type varchar(32),
    object_id   varchar(64),
    detail      jsonb,
    ip_hash     varchar(64),
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs (action);
CREATE INDEX IF NOT EXISTS idx_audit_logs_object ON audit_logs (object_type, object_id);

-- ACM 赛制发气球：气球发放确认状态表（每人每题只发一次）
CREATE TABLE contest_balloon_deliveries (
    id            bigserial PRIMARY KEY,
    contest_id    varchar(32) NOT NULL,
    user_id       bigint NOT NULL,
    problem_label varchar(8) NOT NULL,
    confirmed     boolean NOT NULL DEFAULT FALSE,
    confirmed_by  bigint,
    confirmed_at  timestamptz,
    created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_contest_balloon_uk ON contest_balloon_deliveries (contest_id, user_id, problem_label);
CREATE INDEX IF NOT EXISTS idx_contest_balloon_contest ON contest_balloon_deliveries (contest_id);

ALTER TABLE ONLY assignments ALTER COLUMN id SET DEFAULT nextval('assignments_id_seq'::regclass);

ALTER TABLE ONLY contest_registrations ALTER COLUMN id SET DEFAULT nextval('contest_registrations_id_seq'::regclass);

ALTER TABLE ONLY course_members ALTER COLUMN id SET DEFAULT nextval('course_members_id_seq'::regclass);

ALTER TABLE ONLY courses ALTER COLUMN id SET DEFAULT nextval('courses_id_seq'::regclass);

ALTER TABLE ONLY drafts ALTER COLUMN id SET DEFAULT nextval('drafts_id_seq'::regclass);

ALTER TABLE ONLY notifications ALTER COLUMN id SET DEFAULT nextval('notifications_id_seq'::regclass);

ALTER TABLE ONLY testcase_results ALTER COLUMN id SET DEFAULT nextval('testcase_results_id_seq'::regclass);

ALTER TABLE ONLY users ALTER COLUMN id SET DEFAULT nextval('users_id_seq'::regclass);

ALTER TABLE ONLY assignments
    ADD CONSTRAINT assignments_pkey PRIMARY KEY (id);

ALTER TABLE contest_standing_meta
    ADD CONSTRAINT chk_contest_standing_meta_frozen_at CHECK (((NOT frozen) OR (freeze_at IS NOT NULL))) NOT VALID;

ALTER TABLE ONLY comments
    ADD CONSTRAINT comments_pkey PRIMARY KEY (id);

ALTER TABLE ONLY contest_audit_logs
    ADD CONSTRAINT contest_audit_logs_pkey PRIMARY KEY (id);

ALTER TABLE ONLY contest_clarifications
    ADD CONSTRAINT contest_clarifications_pkey PRIMARY KEY (id);

ALTER TABLE ONLY contest_exam_clients
    ADD CONSTRAINT contest_exam_clients_pkey PRIMARY KEY (id);

ALTER TABLE ONLY contest_exam_events
    ADD CONSTRAINT contest_exam_events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY contest_exam_sessions
    ADD CONSTRAINT contest_exam_sessions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY contest_registrations
    ADD CONSTRAINT contest_registrations_contest_id_user_id_virtual_key UNIQUE (contest_id, user_id, virtual);

ALTER TABLE ONLY contest_registrations
    ADD CONSTRAINT contest_registrations_pkey PRIMARY KEY (id);

ALTER TABLE ONLY contest_standing_meta
    ADD CONSTRAINT contest_standing_meta_pkey PRIMARY KEY (contest_id);

ALTER TABLE ONLY contest_standing_rows
    ADD CONSTRAINT contest_standing_rows_pkey PRIMARY KEY (contest_id, user_id, virtual);

ALTER TABLE ONLY contests
    ADD CONSTRAINT contests_pkey PRIMARY KEY (id);

ALTER TABLE ONLY contests
    ADD CONSTRAINT contests_slug_key UNIQUE (slug);

ALTER TABLE ONLY context_problems
    ADD CONSTRAINT context_problems_context_type_context_id_label_key UNIQUE (context_type, context_id, label);

ALTER TABLE ONLY context_problems
    ADD CONSTRAINT context_problems_context_type_context_id_problem_id_key UNIQUE (context_type, context_id, problem_id);

ALTER TABLE ONLY context_problems
    ADD CONSTRAINT context_problems_pkey PRIMARY KEY (id);

ALTER TABLE ONLY course_members
    ADD CONSTRAINT course_members_course_id_user_id_key UNIQUE (course_id, user_id);

ALTER TABLE ONLY course_members
    ADD CONSTRAINT course_members_pkey PRIMARY KEY (id);

ALTER TABLE ONLY courses
    ADD CONSTRAINT courses_join_code_key UNIQUE (join_code);

ALTER TABLE ONLY courses
    ADD CONSTRAINT courses_pkey PRIMARY KEY (id);

ALTER TABLE ONLY discussion_votes
    ADD CONSTRAINT discussion_votes_pkey PRIMARY KEY (discussion_id, user_id);

ALTER TABLE ONLY discussions
    ADD CONSTRAINT discussions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY drafts
    ADD CONSTRAINT drafts_pkey PRIMARY KEY (id);

ALTER TABLE ONLY judge_tasks
    ADD CONSTRAINT judge_tasks_pkey PRIMARY KEY (id);

ALTER TABLE ONLY notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);

ALTER TABLE ONLY problem_testcase
    ADD CONSTRAINT problem_testcase_pkey PRIMARY KEY (id);

ALTER TABLE ONLY problems
    ADD CONSTRAINT problems_pkey PRIMARY KEY (id);

ALTER TABLE ONLY rating_records
    ADD CONSTRAINT rating_records_pkey PRIMARY KEY (id);

ALTER TABLE ONLY reports
    ADD CONSTRAINT reports_pkey PRIMARY KEY (id);

ALTER TABLE ONLY role_templates
    ADD CONSTRAINT role_templates_pkey PRIMARY KEY (role);

ALTER TABLE ONLY solutions
    ADD CONSTRAINT solutions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY solutions
    ADD CONSTRAINT solutions_problem_id_key UNIQUE (problem_id);

ALTER TABLE ONLY submissions
    ADD CONSTRAINT submissions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY testcase_results
    ADD CONSTRAINT testcase_results_pkey PRIMARY KEY (id);

ALTER TABLE ONLY testcase_results
    ADD CONSTRAINT testcase_results_submission_id_testcase_index_key UNIQUE (submission_id, testcase_index);

ALTER TABLE ONLY contest_exam_clients
    ADD CONSTRAINT uk_contest_exam_clients_session_instance UNIQUE (session_id, client_instance_id);

ALTER TABLE ONLY contest_exam_events
    ADD CONSTRAINT uk_contest_exam_events_client_event UNIQUE (session_id, client_event_id);

ALTER TABLE ONLY contest_exam_sessions
    ADD CONSTRAINT uk_contest_exam_sessions_contest_user UNIQUE (contest_id, user_id);

ALTER TABLE ONLY drafts
    ADD CONSTRAINT uq_drafts_user_problem_context UNIQUE (user_id, problem_id, context_type, context_id);

ALTER TABLE ONLY rating_records
    ADD CONSTRAINT uq_rating_records_contest_user UNIQUE (contest_id, user_id);

ALTER TABLE ONLY users
    ADD CONSTRAINT users_email_key UNIQUE (email);

ALTER TABLE ONLY users
    ADD CONSTRAINT users_handle_key UNIQUE (handle);

ALTER TABLE ONLY users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);

ALTER TABLE ONLY users
    ADD CONSTRAINT users_username_key UNIQUE (username);

CREATE INDEX idx_assignment_course ON assignments USING btree (course_id);

CREATE INDEX idx_cm_course ON course_members USING btree (course_id);

CREATE INDEX idx_cm_user ON course_members USING btree (user_id);

CREATE INDEX idx_comments_discussion ON comments USING btree (discussion_id);

CREATE INDEX idx_comments_parent ON comments USING btree (parent_type, parent_id, created_at);

CREATE INDEX idx_contest_audit_logs_action ON contest_audit_logs USING btree (action, created_at DESC);

CREATE INDEX idx_contest_audit_logs_contest ON contest_audit_logs USING btree (contest_id, created_at DESC);

CREATE INDEX idx_contest_clarifications_contest ON contest_clarifications USING btree (contest_id, created_at DESC);

CREATE INDEX idx_contest_exam_clients_session_seen ON contest_exam_clients USING btree (session_id, last_seen_at DESC);

CREATE INDEX idx_contest_exam_events_contest_received ON contest_exam_events USING btree (contest_id, received_at DESC);

CREATE INDEX idx_contest_exam_sessions_contest_status ON contest_exam_sessions USING btree (contest_id, status, last_seen_at DESC);

CREATE INDEX idx_contest_registrations_contest ON contest_registrations USING btree (contest_id, registered_at DESC);

CREATE INDEX idx_contest_registrations_user ON contest_registrations USING btree (user_id, registered_at DESC);

CREATE INDEX idx_contest_standing_rows_rank ON contest_standing_rows USING btree (contest_id, virtual, rank_no, solved DESC, penalty, total_score DESC);

CREATE INDEX idx_contests_creator ON contests USING btree (creator_id);

CREATE INDEX idx_contests_lifecycle ON contests USING btree (lifecycle_status);

CREATE INDEX idx_contests_origin ON contests USING btree (origin);

CREATE INDEX idx_contests_schedule ON contests USING btree (start_at, end_at);

CREATE INDEX idx_context_problems_context ON context_problems USING btree (context_type, context_id, label);

CREATE INDEX idx_courses_owner ON courses USING btree (owner_id);

CREATE INDEX idx_discussions_problem ON discussions USING btree (problem_id, created_at DESC);

CREATE INDEX idx_discussions_status ON discussions USING btree (problem_id, status);

CREATE INDEX idx_drafts_updated_at ON drafts USING btree (updated_at);

CREATE INDEX idx_drafts_user_problem ON drafts USING btree (user_id, problem_id);

CREATE INDEX idx_judge_tasks_node ON judge_tasks USING btree (node_id);

CREATE INDEX idx_judge_tasks_priority ON judge_tasks USING btree (priority, enqueued_at);

CREATE INDEX idx_judge_tasks_scan ON judge_tasks USING btree (priority, enqueued_at) WHERE (started_at IS NULL);

CREATE INDEX idx_notif_user_read ON notifications USING btree (user_id, read_at);

CREATE INDEX idx_notif_user_time ON notifications USING btree (user_id, created_at DESC);

CREATE INDEX idx_problem_testcase_bound ON problem_testcase USING btree (bound_problem_id);

CREATE INDEX idx_problem_testcase_uploader ON problem_testcase USING btree (uploaded_by);

CREATE INDEX idx_problems_context ON problems USING btree (source_context_type, source_context_id);

CREATE INDEX idx_problems_creator ON problems USING btree (creator_id);

CREATE INDEX idx_problems_difficulty ON problems USING btree (difficulty);

CREATE INDEX idx_problems_kind_scope ON problems USING btree (kind, asset_scope);

CREATE INDEX idx_problems_owner ON problems USING btree (owner_type, owner_id);

CREATE INDEX idx_problems_status ON problems USING btree (status);

CREATE INDEX idx_problems_testcase ON problems USING btree (testcase_id);

CREATE INDEX idx_problems_type ON problems USING btree (type);

CREATE INDEX idx_problems_visibility ON problems USING btree (visibility);

CREATE INDEX idx_rating_records_contest ON rating_records USING btree (contest_id);

CREATE INDEX idx_rating_records_user ON rating_records USING btree (user_id, settled_at DESC);

CREATE INDEX idx_reports_status ON reports USING btree (status);

CREATE INDEX idx_reports_target ON reports USING btree (target_type, target_id);

CREATE INDEX idx_solutions_problem ON solutions USING btree (problem_id);

CREATE INDEX idx_submissions_contest_score_eligible ON submissions USING btree (context_id, contest_run_kind, contest_score_eligible) WHERE ((context_type)::text = 'contest'::text);

CREATE INDEX idx_submissions_context ON submissions USING btree (context_type, context_id);

CREATE INDEX idx_submissions_context_problem ON submissions USING btree (context_type, context_id, problem_id, submitted_at);

CREATE INDEX idx_submissions_context_user ON submissions USING btree (context_type, context_id, user_id, submitted_at);

CREATE INDEX idx_submissions_judge_status ON submissions USING btree (judge_status);

CREATE INDEX idx_submissions_problem ON submissions USING btree (problem_id, submitted_at DESC);

CREATE INDEX idx_submissions_problem_rejudge ON submissions USING btree (problem_id, rejudge_run_kind);

CREATE INDEX idx_submissions_rejudged_from ON submissions USING btree (rejudged_from);

CREATE INDEX idx_submissions_user ON submissions USING btree (user_id, submitted_at DESC);

CREATE INDEX idx_submissions_verdict ON submissions USING btree (verdict);

CREATE INDEX idx_testcase_results_submission ON testcase_results USING btree (submission_id);

CREATE INDEX idx_users_class ON users USING btree (class_name);

CREATE INDEX idx_users_roles ON users USING gin (roles);

CREATE INDEX idx_users_status ON users USING btree (status);

ALTER TABLE ONLY assignments
    ADD CONSTRAINT assignments_course_id_fkey FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE;

ALTER TABLE ONLY assignments
    ADD CONSTRAINT assignments_created_by_fkey FOREIGN KEY (created_by) REFERENCES users(id);

ALTER TABLE ONLY contest_audit_logs
    ADD CONSTRAINT contest_audit_logs_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE ONLY contest_audit_logs
    ADD CONSTRAINT contest_audit_logs_contest_id_fkey FOREIGN KEY (contest_id) REFERENCES contests(id) ON DELETE CASCADE;

ALTER TABLE ONLY contest_clarifications
    ADD CONSTRAINT contest_clarifications_author_id_fkey FOREIGN KEY (author_id) REFERENCES users(id);

ALTER TABLE ONLY contest_clarifications
    ADD CONSTRAINT contest_clarifications_contest_id_fkey FOREIGN KEY (contest_id) REFERENCES contests(id) ON DELETE CASCADE;

ALTER TABLE ONLY contest_clarifications
    ADD CONSTRAINT contest_clarifications_reply_author_id_fkey FOREIGN KEY (reply_author_id) REFERENCES users(id);

ALTER TABLE ONLY contest_exam_clients
    ADD CONSTRAINT contest_exam_clients_session_id_fkey FOREIGN KEY (session_id) REFERENCES contest_exam_sessions(id) ON DELETE CASCADE;

ALTER TABLE ONLY contest_exam_events
    ADD CONSTRAINT contest_exam_events_contest_id_fkey FOREIGN KEY (contest_id) REFERENCES contests(id) ON DELETE CASCADE;

ALTER TABLE ONLY contest_exam_events
    ADD CONSTRAINT contest_exam_events_session_id_fkey FOREIGN KEY (session_id) REFERENCES contest_exam_sessions(id) ON DELETE CASCADE;

ALTER TABLE ONLY contest_exam_events
    ADD CONSTRAINT contest_exam_events_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY contest_exam_sessions
    ADD CONSTRAINT contest_exam_sessions_contest_id_fkey FOREIGN KEY (contest_id) REFERENCES contests(id) ON DELETE CASCADE;

ALTER TABLE ONLY contest_exam_sessions
    ADD CONSTRAINT contest_exam_sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY contest_registrations
    ADD CONSTRAINT contest_registrations_contest_id_fkey FOREIGN KEY (contest_id) REFERENCES contests(id) ON DELETE CASCADE;

ALTER TABLE ONLY contest_registrations
    ADD CONSTRAINT contest_registrations_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY contest_standing_meta
    ADD CONSTRAINT contest_standing_meta_contest_id_fkey FOREIGN KEY (contest_id) REFERENCES contests(id) ON DELETE CASCADE;

ALTER TABLE ONLY contest_standing_rows
    ADD CONSTRAINT contest_standing_rows_contest_id_fkey FOREIGN KEY (contest_id) REFERENCES contests(id) ON DELETE CASCADE;

ALTER TABLE ONLY contest_standing_rows
    ADD CONSTRAINT contest_standing_rows_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY contests
    ADD CONSTRAINT contests_creator_id_fkey FOREIGN KEY (creator_id) REFERENCES users(id);

ALTER TABLE ONLY context_problems
    ADD CONSTRAINT context_problems_problem_id_fkey FOREIGN KEY (problem_id) REFERENCES problems(id) ON DELETE CASCADE;

ALTER TABLE ONLY course_members
    ADD CONSTRAINT course_members_course_id_fkey FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE;

ALTER TABLE ONLY course_members
    ADD CONSTRAINT course_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id);

ALTER TABLE ONLY courses
    ADD CONSTRAINT courses_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES users(id);

ALTER TABLE ONLY discussions
    ADD CONSTRAINT fk_discussions_problem_id FOREIGN KEY (problem_id) REFERENCES problems(id) ON DELETE CASCADE;

ALTER TABLE ONLY drafts
    ADD CONSTRAINT fk_drafts_problem_id FOREIGN KEY (problem_id) REFERENCES problems(id) ON DELETE CASCADE;

ALTER TABLE ONLY problem_testcase
    ADD CONSTRAINT fk_problem_testcase_bound_problem_id FOREIGN KEY (bound_problem_id) REFERENCES problems(id);

ALTER TABLE ONLY solutions
    ADD CONSTRAINT fk_solutions_problem_id FOREIGN KEY (problem_id) REFERENCES problems(id) ON DELETE CASCADE;

ALTER TABLE ONLY submissions
    ADD CONSTRAINT fk_submissions_problem_id FOREIGN KEY (problem_id) REFERENCES problems(id);

ALTER TABLE ONLY judge_tasks
    ADD CONSTRAINT judge_tasks_submission_id_fkey FOREIGN KEY (submission_id) REFERENCES submissions(id);

ALTER TABLE ONLY notifications
    ADD CONSTRAINT notifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id);

ALTER TABLE ONLY rating_records
    ADD CONSTRAINT rating_records_contest_id_fkey FOREIGN KEY (contest_id) REFERENCES contests(id) ON DELETE CASCADE;

ALTER TABLE ONLY rating_records
    ADD CONSTRAINT rating_records_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY submissions
    ADD CONSTRAINT submissions_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id);

ALTER TABLE ONLY testcase_results
    ADD CONSTRAINT testcase_results_submission_id_fkey FOREIGN KEY (submission_id) REFERENCES submissions(id) ON DELETE CASCADE;

-- ===================== 出厂种子账号 =====================
-- super(超管) / admin01(管理员) / teacher01(教师) / 2023012045(普通用户)
INSERT INTO users
    (id, username, handle, real_name, avatar_text, email, student_no, class_name, department,
     roles, extra_grants, status, password_hash, rating, solved, submissions,
     two_factor_enabled, registered_at, updated_at)
VALUES
    (1, 'super', 'super', '李系统', '李', 'super@campus.edu.cn', NULL, NULL, '网络中心',
     '["SUPER"]', '[]', 'active',
     '$argon2id$v=19$m=16384,t=2,p=1$IE/LGfGMhuW/BEyL6RTkrA$4fkEdmf8A1Pgyn0FlNq7+EQUX3hXe8tZO/6kDMTx+iQ',
     1500, 0, 0, FALSE, now(), now()),
    (2, 'admin01', 'admin', '张明远', '张', 'admin01@campus.edu.cn', NULL, NULL, '教务处',
     '["ADMIN"]', '[]', 'active',
     '$argon2id$v=19$m=16384,t=2,p=1$IE/LGfGMhuW/BEyL6RTkrA$4fkEdmf8A1Pgyn0FlNq7+EQUX3hXe8tZO/6kDMTx+iQ',
     1500, 0, 0, FALSE, now(), now()),
    (3, 'teacher01', 'teacher', '王建国', '王', 'teacher01@campus.edu.cn', NULL, NULL, '计算机学院',
     '["TEACHER"]', '[]', 'active',
     '$argon2id$v=19$m=16384,t=2,p=1$UiVyjFa+Ea4gyCEp2gyuOw$y4dw9oQBb7EjfzPT65Uf+Pq/DFN8TxRzoS5RO2I3WUY',
     1478, 0, 0, FALSE, now(), now()),
    (4, '2023012045', 'siyuan', '陈思远', '陈', '2023012045@campus.edu.cn', '2023012045', '计算机2301', NULL,
     '["USER"]', '[]', 'active',
     '$argon2id$v=19$m=16384,t=2,p=1$utL7rFmW/pqGFXZt4vXt8A$O1o4ldHCPt7ze1tk5BXB0hYEwKg4d/7bYtTnCNFoDco',
     1527, 0, 0, FALSE, now(), now())
ON CONFLICT (id) DO NOTHING;

-- 用户序列推进到 4，避免后续插入冲突
SELECT setval('users_id_seq', GREATEST((SELECT COALESCE(MAX(id), 0) FROM users), 4), true);
