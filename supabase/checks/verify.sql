-- DAYFLOW: read-only status check. Safe to run at any time in the Supabase SQL editor.
-- It changes nothing. It answers: which DAYFLOW tables exist, is RLS on, which policies and
-- triggers are active, and has the 2026-12-20 hardening migration been applied?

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
  (select string_agg(tg.tgname, ', ' order by tg.tgname)
     from pg_trigger tg where tg.tgrelid = c.oid and not tg.tgisinternal) as triggers,
  has_table_privilege('anon', c.oid, 'select') as anon_can_select,
  exists (select 1 from pg_trigger tg where tg.tgrelid = c.oid and tg.tgname in (e.t || '_guard', 'preferences_guard')) as hardening_applied
from expected e
left join pg_class c on c.relname = e.t and c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
order by e.t;

-- Expected after the migration: exists = true, rls_enabled = true, anon_can_select = false,
-- hardening_applied = true, policies "own rows select/insert/update [authenticated]"
-- (or "own preferences …" for preferences), and one trigger named <table>_guard.
