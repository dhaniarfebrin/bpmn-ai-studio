-- Slice 1 schema (docs/CLOUD-ARCHITECTURE.md section 3). Every query is scoped by user_id.

create table users (
    id         uuid primary key default gen_random_uuid(),
    sub        text        not null unique,
    email      text,
    created_at timestamptz not null default now(),
    deleted_at timestamptz
);

-- doc is opaque JSON built by the client; the server never parses BPMN.
create table diagrams (
    id             uuid primary key default gen_random_uuid(),
    user_id        uuid        not null references users (id) on delete cascade,
    client_id      text        not null,
    name           text        not null default '',
    rev            integer     not null default 1 check (rev >= 1),
    schema_version integer     not null default 1,
    doc            jsonb       not null,
    updated_at     timestamptz not null default now(),
    deleted_at     timestamptz,
    unique (user_id, client_id)
);

create index diagrams_user_updated_idx on diagrams (user_id, updated_at);

-- The share token itself is never stored, only its hash.
create table shares (
    id         uuid primary key default gen_random_uuid(),
    diagram_id uuid        not null references diagrams (id) on delete cascade,
    token_hash text        not null unique,
    created_at timestamptz not null default now(),
    expires_at timestamptz,
    revoked_at timestamptz
);

create index shares_diagram_idx on shares (diagram_id);
