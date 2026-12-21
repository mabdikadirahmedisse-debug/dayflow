-- Checks after migrating tests/db/fixtures/legacy-insecure.sql (twice).
\set ON_ERROR_STOP 1
\set A '''aaaaaaaa-0000-0000-0000-000000000001'''
\set B '''bbbbbbbb-0000-0000-0000-000000000002'''

select t.eq((select count(*) from pg_policies where tablename = 'tasks'), 3::bigint, 'leftover tasks policies replaced by exactly select/insert/update');
select t.ok(not exists (select 1 from pg_policies where schemaname = 'public' and (qual = 'true' or with_check = 'true')), 'no "allow everything" policy remains on any table');
select t.ok(not exists (select 1 from pg_policies where schemaname = 'public' and 'anon' = any(roles)), 'no policy for anonymous visitors remains');
select t.ok((select relrowsecurity from pg_class where oid = 'public.notes'::regclass), 'RLS turned on for the table that had none');
select t.ok(not has_table_privilege('public', 'public.tasks', 'select'), 'PUBLIC grant removed');
select t.eq((select data->>'title' from public.tasks where id = 'aaaa0000-0000-0000-0000-0000000000a1'), 'A private task', 'existing rows kept');

set role anon;
select t.login(null);
select t.throws('select * from public.tasks', 'anon can no longer read tasks');
reset role;

set role authenticated;
select t.login(:B);
select t.eq((select count(*) from public.tasks), 1::bigint, 'B now sees only its own task');
select t.eq((select count(*) from public.notes), 0::bigint, 'B cannot see A''s notes');
select t.eq((select count(*) from public.preferences), 0::bigint, 'B cannot see A''s preferences');

-- Account deletion works even though these tables have no ON DELETE CASCADE.
select t.login(:A);
select public.dayflow_delete_account();
reset role;
select t.eq((select count(*) from auth.users where id = :A), 0::bigint, 'A''s account deleted despite the restricting foreign keys');
select t.eq((select count(*) from public.tasks where user_id = :A) + (select count(*) from public.notes where user_id = :A) + (select count(*) from public.preferences where user_id = :A), 0::bigint, 'and none of A''s rows are left behind');
select t.eq((select count(*) from public.tasks where user_id = :B), 1::bigint, 'B''s data is untouched');
