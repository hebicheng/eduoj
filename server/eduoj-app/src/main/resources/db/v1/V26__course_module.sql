-- V3 课程模块（docs/04 v2.0：课程为教学容器壳，作业/考试复用比赛引擎活动能力）
-- 设计要点：courses 不存题目/计分/时间窗，只存容器信息与加课码；
--           作业/考试统一落在 assignments 表，type 区分 homework|exam，
--           activity_id 引用比赛引擎活动配置（阶段2 ActivityEngineFacade 打通后使用）。

CREATE TABLE IF NOT EXISTS courses (
    id          BIGSERIAL PRIMARY KEY,
    name        VARCHAR(120) NOT NULL,
    description TEXT,
    join_code   VARCHAR(16)  NOT NULL UNIQUE,            -- 加课码（学生凭码加入）
    status      VARCHAR(16)  NOT NULL DEFAULT 'draft',   -- draft | published | archived
    owner_id    BIGINT       NOT NULL REFERENCES users(id),
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_courses_owner ON courses(owner_id);

CREATE TABLE IF NOT EXISTS course_members (
    id          BIGSERIAL PRIMARY KEY,
    course_id   BIGINT       NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    user_id     BIGINT       NOT NULL REFERENCES users(id),
    role        VARCHAR(16)  NOT NULL DEFAULT 'student', -- owner | teacher | student
    joined_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    UNIQUE (course_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_cm_course ON course_members(course_id);
CREATE INDEX IF NOT EXISTS idx_cm_user ON course_members(user_id);

CREATE TABLE IF NOT EXISTS assignments (
    id          BIGSERIAL PRIMARY KEY,
    course_id   BIGINT       NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    type        VARCHAR(16)  NOT NULL,                   -- homework | exam
    title       VARCHAR(120) NOT NULL,
    description TEXT,
    status      VARCHAR(16)  NOT NULL DEFAULT 'draft',   -- draft | published | closed | graded
    starts_at   TIMESTAMPTZ,
    ends_at     TIMESTAMPTZ,
    activity_id BIGINT,                                  -- 引用比赛引擎活动配置（阶段2 使用）
    created_by  BIGINT       NOT NULL REFERENCES users(id),
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_assignment_course ON assignments(course_id);
