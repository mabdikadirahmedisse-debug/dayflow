-- DAYFLOW: read-only status check. Safe to run at any time (SQL editor, psql or the CI workflow).
-- It reads only system catalogs (table, policy, trigger, grant and publication definitions).
-- It never reads a user's tasks, notes, money records or any other row, and it changes nothing:
-- everything runs inside a READ ONLY transaction that is rolled back at the end, so the server
-- itself would refuse any write.

begin transaction read only;
set local statement_timeout = '60s';
-- Refuse to continue unless the server really treats this transaction as read-only.
do $$ begin
  if current_setting('transaction_read_only') <> 'on' then
    raise exception 'verify.sql stopped: the transaction is not read-only';
  end if;
end $$;

-- 1. One line per DAYFLOW table.
with expected(t) as (
  values ('preferences'),('tasks'),('projects'),('project_folders'),('project_sections'),('labels'),
         ('saved_filters'),('task_completions'),('events'),('habits'),('habit_completions'),('note_folders'),
         ('notes'),('budget_categories'),('finance_transactions'),('budgets'),('savings_goals'),('goals'),
         ('notifications'),('activity_log')
)
select
  e.t as table_name,
  c.oid is not null as exists,
  coalesce(c.relrowsecurity, false) as rls_enabled,
  (select string_agg(p.policyname || ' [' || array_to_string(p.roles, ',') || ']', '; ' order by p.policyname)
     from pg_policies p where p.schemaname = 'public' and p.tablename = e.t) as policies,
  (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = e.t
     and (p.qual = 'true' or p.with_check = 'true' or p.roles && array['public','anon']::name[])) as open_policies,
  (select string_agg(tg.tgname, ', ' order by tg.tgname)
     from pg_trigger tg where tg.tgrelid = c.oid and not tg.tgisinternal) as triggers,
  has_table_privilege('anon', c.oid, 'select') as anon_can_select,
  has_table_privilege('authenticated', c.oid, 'delete') as authenticated_can_delete,
  exists (select 1 from information_schema.columns ic where ic.table_schema = 'public' and ic.table_name = e.t
          and ic.column_name = case when e.t = 'preferences' then 'prefs' else 'data' end) as has_dayflow_columns,
  exists (select 1 from pg_trigger tg where tg.tgrelid = c.oid and tg.tgname in (e.t || '_guard', 'preferences_guard')) as hardening_applied
from expected e
left join pg_class c on c.relname = e.t and c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
order by e.t;

-- 2. Project-wide facts the migration depends on (one row).
select
  (select string_agg(relname || '=' || relkind::text, ', ') from pg_class
     where relnamespace = 'public'::regnamespace and relname in (
       'preferences','tasks','projects','project_folders','project_sections','labels','saved_filters',
       'task_completions','events','habits','habit_completions','note_folders','notes','budget_categories',
       'finance_transactions','budgets','savings_goals','goals','notifications','activity_log')
     and relkind not in ('r', 'p')) as dayflow_names_used_by_non_tables,
  (select relkind::text from pg_class where oid = to_regclass('public.profiles')) as profiles_kind,
  (select string_agg(p.oid::regprocedure::text || case when coalesce(obj_description(p.oid, 'pg_proc'), '') like 'DAYFLOW-managed%'
            then ' [DAYFLOW]' else ' [NOT DAYFLOW]' end, ', ' order by p.proname)
     from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'dayflow\_%') as dayflow_functions,
  has_table_privilege(current_user, 'auth.users', 'delete') as current_role_can_delete_auth_users,
  (select puballtables from pg_publication where pubname = 'supabase_realtime') as realtime_for_all_tables,
  (select count(*) from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public') as realtime_public_tables,
  to_regclass('supabase_migrations.schema_migrations') is not null as migration_history_exists,
  current_user as checked_as;

rollback;

-- Expected after the migration, for every table: exists, rls_enabled, has_dayflow_columns and
-- hardening_applied = true; open_policies = 0; anon_can_select and authenticated_can_delete = false;
-- policies "own rows select/insert/update [authenticated]" ("own preferences …" for preferences);
-- one trigger named <table>_guard. Project row: dayflow_names_used_by_non_tables empty;
-- dayflow_functions lists dayflow_delete_account(), dayflow_guard_preferences() and dayflow_guard_row(),
-- each marked [DAYFLOW]. Before the migration, a function marked [NOT DAYFLOW] means it will stop.
-- Before the migration: a table with has_dayflow_columns = false, or any name listed in
-- dayflow_names_used_by_non_tables, means the migration will stop (and change nothing).
