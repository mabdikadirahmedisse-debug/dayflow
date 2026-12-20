-- Behaviour checks run after the migration. Each line prints "ok - …" or stops with "FAIL: …".
\set ON_ERROR_STOP 1
\set A '''aaaaaaaa-0000-0000-0000-000000000001'''
\set B '''bbbbbbbb-0000-0000-0000-000000000002'''

-- Users exist in the fresh-database scenario too.
insert into auth.users (id, email) values (:A, 'a@example.test'), (:B, 'b@example.test') on conflict do nothing;

-- ---------------------------------------------------------------- structure
select t.ok(not exists (select 1 from pg_views where schemaname = 'public' and viewname = 'profiles'), 'profiles view removed');
select t.eq((select count(*) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relrowsecurity), 20::bigint, 'RLS enabled on all 20 tables');
select t.eq((select count(*) from pg_trigger where tgname like '%\_guard' and not tgisinternal), 20::bigint, 'guard trigger on all 20 tables');
select t.eq((select count(*) from pg_trigger where tgname like '%\_touch'), 0::bigint, 'old touch triggers replaced');
select t.eq((select count(*) from pg_publication_tables where pubname = 'supabase_realtime'), 19::bigint, 'all 19 collections in the realtime publication');
select t.ok(not has_table_privilege('anon', 'public.tasks', 'select'), 'anon has no select grant');
select t.ok(not has_table_privilege('authenticated', 'public.tasks', 'delete'), 'authenticated has no hard-delete grant');
select t.ok(not has_function_privilege('anon', 'public.dayflow_delete_account()', 'execute'), 'anon cannot call dayflow_delete_account');
select t.ok((select 'search_path=""' = any(proconfig) from pg_proc where proname = 'dayflow_guard_row'), 'guard function has fixed search_path');

-- ---------------------------------------------------------------- anonymous visitors
set role anon;
select t.login(null);
select t.throws('select * from public.tasks', 'anon cannot read tasks');
select t.throws($$insert into public.tasks (id, user_id, data) values (gen_random_uuid(), 'aaaaaaaa-0000-0000-0000-000000000001', '{}')$$, 'anon cannot write tasks');
select t.throws('select public.dayflow_delete_account()', 'anon cannot delete accounts');
reset role;

-- ---------------------------------------------------------------- user A writes
set role authenticated;
select t.login(:A);
-- PostgREST upsert shape used by the app: insert … on conflict (id) do update.
insert into public.tasks (id, user_id, data, deleted, updated_at)
  values ('aaaa0000-0000-0000-0000-00000000000a', :A, '{"title":"v2"}', false, '2026-12-10T10:00:02Z')
  on conflict (id) do update set data = excluded.data, deleted = excluded.deleted, updated_at = excluded.updated_at, user_id = excluded.user_id;
select t.eq((select data->>'title' from public.tasks where id = 'aaaa0000-0000-0000-0000-00000000000a'), 'v2', 'A can create a task');

-- Stale write (older updated_at) is ignored; the newer server copy stays.
select synced_at as before_sync from public.tasks where id = 'aaaa0000-0000-0000-0000-00000000000a' \gset
insert into public.tasks (id, user_id, data, deleted, updated_at)
  values ('aaaa0000-0000-0000-0000-00000000000a', :A, '{"title":"v1-stale"}', false, '2026-12-10T10:00:01Z')
  on conflict (id) do update set data = excluded.data, deleted = excluded.deleted, updated_at = excluded.updated_at, user_id = excluded.user_id;
select t.eq((select data->>'title' from public.tasks where id = 'aaaa0000-0000-0000-0000-00000000000a'), 'v2', 'stale update is ignored (newest edit wins)');
select t.ok((select synced_at > :'before_sync' from public.tasks where id = 'aaaa0000-0000-0000-0000-00000000000a'), 'stale update bumps synced_at so the stale device pulls the newer copy');

-- Equal timestamp = retry of the same write: accepted (idempotent).
insert into public.tasks (id, user_id, data, deleted, updated_at)
  values ('aaaa0000-0000-0000-0000-00000000000a', :A, '{"title":"v2"}', false, '2026-12-10T10:00:02Z')
  on conflict (id) do update set data = excluded.data, deleted = excluded.deleted, updated_at = excluded.updated_at, user_id = excluded.user_id;
select t.eq((select count(*) from public.tasks where id = 'aaaa0000-0000-0000-0000-00000000000a'), 1::bigint, 'retrying the same upsert creates no duplicate');

-- Newer write wins.
update public.tasks set data = '{"title":"v3"}', updated_at = '2026-12-10T10:00:03Z' where id = 'aaaa0000-0000-0000-0000-00000000000a';
select t.eq((select data->>'title' from public.tasks where id = 'aaaa0000-0000-0000-0000-00000000000a'), 'v3', 'newer update is applied');

-- A device clock far in the future is clamped to at most now() + 5 minutes.
insert into public.tasks (id, user_id, data, updated_at) values ('aaaa0000-0000-0000-0000-00000000000b', :A, '{"title":"future"}', now() + interval '1 year');
select t.ok((select updated_at <= now() + interval '5 minutes' from public.tasks where id = 'aaaa0000-0000-0000-0000-00000000000b'), 'future timestamps are clamped');

-- Tombstones drop their data.
update public.tasks set deleted = true, data = '{"title":"should vanish"}', updated_at = '2026-12-10T10:00:04Z' where id = 'aaaa0000-0000-0000-0000-00000000000a';
select t.ok((select deleted and data is null from public.tasks where id = 'aaaa0000-0000-0000-0000-00000000000a'), 'deleted rows keep no data');
-- An older edit can't resurrect a newer delete.
update public.tasks set deleted = false, data = '{"title":"zombie"}', updated_at = '2026-12-10T10:00:03.5Z' where id = 'aaaa0000-0000-0000-0000-00000000000a';
select t.ok((select deleted from public.tasks where id = 'aaaa0000-0000-0000-0000-00000000000a'), 'older edit cannot undo a newer delete');

-- Size limit.
select t.throws($$insert into public.notes (id, user_id, data) values (gen_random_uuid(), 'aaaaaaaa-0000-0000-0000-000000000001', jsonb_build_object('body', repeat('x', 300000)))$$, 'rows over 256 KB are rejected');
insert into public.notes (id, user_id, data) values ('aaaa0000-0000-0000-0000-00000000000c', :A, jsonb_build_object('body', repeat('x', 100000)));
select t.ok(true, 'rows under the limit are accepted');

-- No hard deletes, no owner changes.
select t.throws($$delete from public.tasks where id = 'aaaa0000-0000-0000-0000-00000000000b'$$, 'clients cannot hard-delete rows');
select t.throws($$update public.tasks set user_id = 'bbbbbbbb-0000-0000-0000-000000000002' where id = 'aaaa0000-0000-0000-0000-00000000000b'$$, 'a row cannot be given to another user');

-- Activity history is a normal private collection.
insert into public.activity_log (id, user_id, data) values ('aaaa0000-0000-0000-0000-0000000000ac', :A, '{"action":"Task deleted"}');
select t.ok(true, 'A can record activity');
select t.throws($$delete from public.activity_log where id = 'aaaa0000-0000-0000-0000-0000000000ac'$$, 'activity cannot be hard-deleted');

-- Preferences: newest wins.
insert into public.preferences (user_id, display_name, prefs, updated_at) values (:A, 'Alice', '{"onboarded":true,"theme":"light"}', '2026-12-10T10:00:05Z')
  on conflict (user_id) do update set display_name = excluded.display_name, prefs = excluded.prefs, updated_at = excluded.updated_at;
insert into public.preferences (user_id, display_name, prefs, updated_at) values (:A, 'Old name', '{"onboarded":false}', '2026-12-10T09:00:00Z')
  on conflict (user_id) do update set display_name = excluded.display_name, prefs = excluded.prefs, updated_at = excluded.updated_at;
select t.eq((select prefs->>'onboarded' from public.preferences where user_id = :A), 'true', 'stale preferences (e.g. a fresh device) cannot reset onboarding');
select t.eq((select display_name from public.preferences where user_id = :A), 'Alice', 'stale preferences keep the newer name');

-- ---------------------------------------------------------------- user B is isolated from A
select t.login(:B);
select t.eq((select count(*) from public.tasks where user_id = :A), 0::bigint, 'B cannot see any of A''s tasks');
select t.eq((select count(*) from public.preferences where user_id = :A), 0::bigint, 'B cannot see A''s preferences');
select t.eq((select count(*) from public.notes), 0::bigint, 'B sees no notes (all belong to A)');
select t.eq((select count(*) from public.activity_log), 0::bigint, 'B cannot see A''s activity history');
update public.tasks set data = '{"title":"hacked"}', updated_at = now() where id = 'aaaa0000-0000-0000-0000-00000000000b';
reset role;
select t.eq((select data->>'title' from public.tasks where id = 'aaaa0000-0000-0000-0000-00000000000b'), 'future', 'B''s update of A''s row changes nothing');
set role authenticated;
select t.login(:B);
select t.throws($$insert into public.tasks (id, user_id, data, updated_at) values ('aaaa0000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000002', '{"title":"takeover"}', now() + interval '1 minute') on conflict (id) do update set data = excluded.data, updated_at = excluded.updated_at, user_id = excluded.user_id$$, 'B cannot overwrite A''s row by upserting its id');
select t.throws($$insert into public.tasks (id, user_id, data) values (gen_random_uuid(), 'aaaaaaaa-0000-0000-0000-000000000001', '{"title":"planted"}')$$, 'B cannot create rows owned by A');
select t.throws($$insert into public.preferences (user_id, prefs) values ('aaaaaaaa-0000-0000-0000-000000000001', '{}') on conflict (user_id) do update set prefs = excluded.prefs$$, 'B cannot overwrite A''s preferences');
insert into public.tasks (id, user_id, data) values ('bbbb0000-0000-0000-0000-00000000000b', :B, '{"title":"B task"}');
select t.ok(true, 'B can write its own rows');

-- ---------------------------------------------------------------- account deletion
select t.login(:A);
select public.dayflow_delete_account();
reset role;
select t.eq((select count(*) from auth.users where id = :A), 0::bigint, 'dayflow_delete_account removes the caller');
select t.eq((select count(*) from public.tasks where user_id = :A) + (select count(*) from public.notes where user_id = :A) + (select count(*) from public.activity_log where user_id = :A) + (select count(*) from public.preferences where user_id = :A), 0::bigint, 'and every row they owned');
select t.ok((select count(*) from auth.users where id = :B) = 1 and (select count(*) from public.tasks where user_id = :B) >= 1, 'other users are untouched');
