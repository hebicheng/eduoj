-- 练习合集（docs/24）：合集是练习的有序引用容器（"壳"），不新增判题上下文。
-- 与练习解耦：practice_collection_items.practice_id 软引用 contests.id（origin='practice'），
-- 练习删除后条目软悬挂，查询时按 contests 过滤，不联动删除，不动练习删除既有链路。
-- 合集可见性仅 public/private 两档（无口令）；状态仅 published/archived。
CREATE TABLE practice_collections (
    id          bigserial PRIMARY KEY,
    name        varchar(120)  NOT NULL,
    brief       varchar(255)  NOT NULL DEFAULT '',
    description text          NOT NULL DEFAULT '',
    cover_url   varchar(512),
    visibility  varchar(16)   NOT NULL DEFAULT 'public',    -- public | private
    status      varchar(16)   NOT NULL DEFAULT 'published', -- published | archived
    owner_id    bigint        NOT NULL,
    created_at  timestamptz   NOT NULL DEFAULT now(),
    updated_at  timestamptz   NOT NULL DEFAULT now()
);

CREATE TABLE practice_collection_items (
    id            bigserial   PRIMARY KEY,
    collection_id bigint      NOT NULL REFERENCES practice_collections(id) ON DELETE CASCADE,
    practice_id   varchar(32) NOT NULL,
    sort_order    integer     NOT NULL DEFAULT 0,
    created_at    timestamptz NOT NULL DEFAULT now(),
    UNIQUE (collection_id, practice_id)
);

CREATE INDEX idx_pci_collection ON practice_collection_items (collection_id, sort_order);
CREATE INDEX idx_pci_practice   ON practice_collection_items (practice_id);
