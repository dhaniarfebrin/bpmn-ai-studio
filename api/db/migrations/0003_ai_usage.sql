-- Slice 2 managed AI (docs/CLOUD-ARCHITECTURE.md section 9). One row per chat message the client
-- submitted (X-Studio-Message): calls counts the provider calls it fanned out into, cost_micro is
-- the cost in millionths of a USD. Never stores prompts or replies.
create table ai_messages (
    user_id    uuid        not null references users (id) on delete cascade,
    message_id text        not null,
    day        date        not null,
    calls      integer     not null default 0,
    cost_micro bigint      not null default 0,
    created_at timestamptz not null default now(),
    primary key (user_id, message_id)
);

-- Per account and Asia/Jakarta day: the quota counter (messages) and usage totals. The monthly
-- budget is the sum of cost_micro over the month's rows.
create table ai_usage (
    user_id       uuid    not null references users (id) on delete cascade,
    day           date    not null,
    messages      integer not null default 0,
    calls         integer not null default 0,
    input_tokens  bigint  not null default 0,
    cached_tokens bigint  not null default 0,
    output_tokens bigint  not null default 0,
    cost_micro    bigint  not null default 0,
    primary key (user_id, day)
);

create index ai_usage_day_idx on ai_usage (day);
