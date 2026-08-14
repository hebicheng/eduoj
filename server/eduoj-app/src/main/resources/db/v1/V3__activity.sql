-- 活动报名管理(独立业务,与比赛参赛 contest_registrations 解耦)
-- 三张表:activities(活动定义) / activity_registrations(报名记录) / activity_registration_members(组队队员)

CREATE TABLE activities (
    id character varying(32) NOT NULL,
    slug character varying(64),
    title character varying(255) NOT NULL,
    tagline character varying(255),
    description text DEFAULT ''::text NOT NULL,
    cover_key character varying(512),
    poster_key character varying(512),
    category character varying(32) DEFAULT 'other'::character varying NOT NULL,
    visibility character varying(16) DEFAULT 'public'::character varying NOT NULL,
    password character varying(128),
    registration_mode character varying(16) DEFAULT 'individual'::character varying NOT NULL,
    team_min integer DEFAULT 1 NOT NULL,
    team_max integer,
    capacity integer,
    require_approval boolean DEFAULT false NOT NULL,
    form_schema jsonb DEFAULT '{}'::jsonb NOT NULL,          -- 逐人/逐队员字段定义(数组)
    team_form_schema jsonb DEFAULT '[]'::jsonb NOT NULL,     -- 整队字段定义(数组,非对象)
    banner_enabled boolean DEFAULT true NOT NULL,
    banner_weight integer DEFAULT 0 NOT NULL,
    status character varying(16) DEFAULT 'draft'::character varying NOT NULL,
    start_at timestamp with time zone NOT NULL,
    end_at timestamp with time zone NOT NULL,
    event_start_at timestamp with time zone,
    event_end_at timestamp with time zone,
    location character varying(255),
    organizer character varying(255),
    created_by bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE activity_registrations (
    id character varying(32) NOT NULL,
    activity_id character varying(32) NOT NULL,
    user_id bigint NOT NULL,
    team_name character varying(255),
    status character varying(16) DEFAULT 'pending'::character varying NOT NULL,
    form_data jsonb DEFAULT '{}'::jsonb NOT NULL,            -- 报名人个人字段答案
    team_form_data jsonb DEFAULT '{}'::jsonb NOT NULL,       -- 整队字段答案
    member_count integer DEFAULT 1 NOT NULL,
    reviewed_by bigint,
    reviewed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE activity_registration_members (
    id character varying(32) NOT NULL,
    registration_id character varying(32) NOT NULL,
    idx integer DEFAULT 0 NOT NULL,
    name character varying(128) NOT NULL,
    student_no character varying(64),
    phone character varying(32),
    school character varying(255),
    email character varying(255),
    extra jsonb DEFAULT '{}'::jsonb NOT NULL
);

-- 主键
ALTER TABLE ONLY activities
    ADD CONSTRAINT activities_pkey PRIMARY KEY (id);
ALTER TABLE ONLY activities
    ADD CONSTRAINT activities_slug_key UNIQUE (slug);
ALTER TABLE ONLY activity_registrations
    ADD CONSTRAINT activity_registrations_pkey PRIMARY KEY (id);
ALTER TABLE ONLY activity_registration_members
    ADD CONSTRAINT activity_registration_members_pkey PRIMARY KEY (id);

-- 唯一约束:同一用户在同一活动个人报名只一条;组队按队长去重
ALTER TABLE ONLY activity_registrations
    ADD CONSTRAINT activity_registrations_activity_user_key UNIQUE (activity_id, user_id);

-- 索引
CREATE INDEX idx_activities_status_banner ON activities USING btree (status, banner_enabled, banner_weight);
CREATE INDEX idx_activities_schedule ON activities USING btree (start_at, end_at);
CREATE INDEX idx_activities_created ON activities USING btree (created_at DESC);
CREATE INDEX idx_activity_registrations_activity ON activity_registrations USING btree (activity_id, created_at DESC);
CREATE INDEX idx_activity_registrations_user ON activity_registrations USING btree (user_id, created_at DESC);
CREATE INDEX idx_activity_registration_members_reg ON activity_registration_members USING btree (registration_id, idx);

-- 外键
ALTER TABLE ONLY activities
    ADD CONSTRAINT activities_created_by_fkey FOREIGN KEY (created_by) REFERENCES users(id);
ALTER TABLE ONLY activity_registrations
    ADD CONSTRAINT activity_registrations_activity_id_fkey FOREIGN KEY (activity_id) REFERENCES activities(id) ON DELETE CASCADE;
ALTER TABLE ONLY activity_registrations
    ADD CONSTRAINT activity_registrations_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE ONLY activity_registration_members
    ADD CONSTRAINT activity_registration_members_reg_id_fkey FOREIGN KEY (registration_id) REFERENCES activity_registrations(id) ON DELETE CASCADE;
