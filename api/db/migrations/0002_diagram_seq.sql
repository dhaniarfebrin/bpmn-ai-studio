-- Sync cursor: a per-database sequence stamped on every insert, update, tombstone and revive.
-- Writers take it only while holding the account's users-row lock (see store/diagrams.go), so
-- within one account commit order equals seq order and a client cursor never skips a commit.
create sequence diagrams_seq;

alter table diagrams add column seq bigint;

update diagrams d set seq = o.n
from (select id, nextval('diagrams_seq') as n from (select id from diagrams order by updated_at, id) s) o
where d.id = o.id;

alter table diagrams alter column seq set not null;

drop index diagrams_user_updated_idx;
create index diagrams_user_seq_idx on diagrams (user_id, seq);
