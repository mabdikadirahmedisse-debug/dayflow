-- DAYFLOW migration: cloud hardening (2026-12-20)
--
-- Safe whether or not supabase/schema.sql was run before:
--   * on an empty project it creates every table it needs;
--   * on a project that already has the v1 schema it upgrades it in place;
--   * on tables missing some DAYFLOW columns it adds them;
--   * on tables with an incompatible shape it stops before changing anything (one transaction).
-- It can be run more than once.
--
-- What it changes (and nothing else):
--   Tables     Creates the 20 DAYFLOW tables that don't exist yet (public.preferences + 19 collection
--              tables, incl. public.activity_log). On existing DAYFLOW tables it only ADDS missing
--              columns (data, deleted, updated_at, synced_at; display_name, prefs, updated_at on
--              preferences), indexes, a guard trigger and NOT VALID size limits. No table, column or
--              row is deleted or renamed, existing values are not edited, and existing rows are not
--              re-checked against the size limits. (If a table lacks synced_at, adding it fills that
--              column for every row, which briefly locks that table; on a v1 schema it already exists.)
--   Server     "Newest edit wins" per record (an older update is ignored and re-sent to the device);
--   rules      timestamps more than 5 minutes in the future are clamped; deleted rows keep no data;
--              rows can't change owner; rows over 256 KB (64 KB for settings) are refused.
--   RLS        Turned on for every DAYFLOW table. EVERY existing policy on these 20 tables is dropped,
--              whatever its name, and replaced by "own rows" select/insert/update for signed-in users
--              (policies are combined with OR, so one leftover open policy would expose all rows).
--   Grants     On these 20 tables: all access removed from PUBLIC, anon and authenticated; then
--              authenticated gets select, insert, update (no delete: the app uses tombstones).
--              service_role and postgres (dashboard, backups) are not changed.
--   Realtime   Adds the DAYFLOW tables to the supabase_realtime publication (if it lists tables).
--   Functions  Creates/replaces public.dayflow_guard_preferences, public.dayflow_guard_row,
--              public.touch_synced_at (kept for v1 compatibility) and public.delete_my_account
--              (callable by signed-in users only; deletes only the caller's rows and account).
--   Removed    Old v1 triggers <table>_touch, and the v1 view public.profiles — only if it is
--              DAYFLOW's own broken view; any other "profiles" table or view is left alone.
--
-- Safety: it first checks every existing DAYFLOW-named table. If one has an incompatible shape, is
-- not a table, or lacks a data column (so it may belong to another app), it stops with a clear
-- message before changing anything. Everything runs in one transaction: it applies completely or
-- not at all. Running it again changes nothing further.

begin;

-- ---------------------------------------------------------------- compatibility check (changes nothing)
-- If a DAYFLOW table already exists with a shape this migration can't safely upgrade, stop here.
-- The whole migration runs in one transaction, so stopping means nothing at all was changed.
do $$
declare
  t text; col record; problems text[] := '{}';
  expected_types constant jsonb := '{"id":"uuid","user_id":"uuid","data":"jsonb","deleted":"boolean","updated_at":"timestamp with time zone","synced_at":"timestamp with time zone"}';
begin
  foreach t in array array[
    'tasks','projects','project_folders','project_sections','labels','saved_filters','task_completions',
    'events','habits','habit_completions','note_folders','notes','budget_categories','finance_transactions',
    'budgets','savings_goals','goals','notifications','activity_log']
  loop
    continue when to_regclass('public.' || t) is null;
    if (select c.relkind from pg_class c where c.oid = ('public.' || t)::regclass) not in ('r', 'p') then
      problems := problems || format('public.%s exists but is not a table (a view or another kind of object)', t);
      continue;
    end if;
    for col in select column_name, data_type from information_schema.columns where table_schema = 'public' and table_name = t loop
      if expected_types ? col.column_name and expected_types->>col.column_name <> col.data_type then
        problems := problems || format('public.%s.%s is %s (expected %s)', t, col.column_name, col.data_type, expected_types->>col.column_name);
      end if;
    end loop;
    if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t and column_name = 'id') then
      problems := problems || format('public.%s has no id column', t);
    end if;
    if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t and column_name = 'data') then
      problems := problems || format('public.%s has no data column, so it may belong to another app', t);
    end if;
    if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t and column_name = 'user_id') then
      problems := problems || format('public.%s has no user_id column, so row owners are unknown', t);
    end if;
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t and column_name = 'id')
       and not exists (
         select 1 from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
         where i.indrelid = ('public.' || t)::regclass and i.indisunique and i.indnatts = 1 and a.attname = 'id') then
      problems := problems || format('public.%s.id is not unique (needs a primary key)', t);
    end if;
  end loop;
  if to_regclass('public.preferences') is not null and not exists (
       select 1 from information_schema.columns where table_schema = 'public' and table_name = 'preferences' and column_name = 'user_id' and data_type = 'uuid') then
    problems := problems || 'public.preferences has no uuid user_id column'::text;
  end if;
  if array_length(problems, 1) > 0 then
    raise exception 'DAYFLOW migration stopped before changing anything: %', array_to_string(problems, '; ')
      using hint = 'Nothing was modified. Share this message with the developer.';
  end if;
end $$;

-- ---------------------------------------------------------------- preferences (one row per user)
create table if not exists public.preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  prefs jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
-- Columns that older or hand-made versions of the table may lack.
alter table public.preferences add column if not exists display_name text not null default '';
alter table public.preferences add column if not exists prefs jsonb not null default '{}'::jsonb;
alter table public.preferences add column if not exists updated_at timestamptz not null default now();
alter table public.preferences enable row level security;

create or replace function public.dayflow_guard_preferences() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.updated_at > now() + interval '5 minutes' then
    new.updated_at := now() + interval '5 minutes';
  end if;
  if tg_op = 'UPDATE' then
    if new.user_id is distinct from old.user_id then
      raise exception 'user_id cannot change' using errcode = '42501';
    end if;
    if new.updated_at < old.updated_at then
      -- Stale settings from a device that was offline: keep the newer server copy.
      new.prefs := old.prefs;
      new.display_name := old.display_name;
      new.updated_at := old.updated_at;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists preferences_guard on public.preferences;
create trigger preferences_guard before insert or update on public.preferences
  for each row execute function public.dayflow_guard_preferences();

-- Every existing policy is replaced, whatever its name: policies are combined with OR, so one leftover
-- permissive policy (e.g. a dashboard template such as "Enable read access for all users") would let any
-- user read everyone's rows. Policies hold no data, so dropping them loses nothing.
do $$ declare pol text; begin
  for pol in select policyname from pg_policies where schemaname = 'public' and tablename = 'preferences' loop
    execute format('drop policy %I on public.preferences', pol);
  end loop;
end $$;
create policy "own preferences select" on public.preferences for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "own preferences insert" on public.preferences for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "own preferences update" on public.preferences for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

revoke all on table public.preferences from public, anon, authenticated;
grant select, insert, update on table public.preferences to authenticated;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'preferences_prefs_size') then
    alter table public.preferences add constraint preferences_prefs_size
      check (octet_length(prefs::text) <= 65536) not valid;
  end if;
end $$;

-- ---------------------------------------------------------------- collection tables
-- Kept for databases that ran schema.sql v1; no trigger uses it after this migration.
create or replace function public.touch_synced_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.synced_at := clock_timestamp(); return new; end $$;

create or replace function public.dayflow_guard_row() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- A device whose clock runs ahead must not win every future conflict.
  if new.updated_at > now() + interval '5 minutes' then
    new.updated_at := now() + interval '5 minutes';
  end if;
  if tg_op = 'UPDATE' then
    if new.user_id is distinct from old.user_id then
      raise exception 'user_id cannot change' using errcode = '42501';
    end if;
    if new.updated_at < old.updated_at then
      -- Stale write: the server already has a newer version of this record. Keep it.
      -- synced_at is still bumped below, so the sending device pulls the newer version back.
      new.data := old.data;
      new.deleted := old.deleted;
      new.updated_at := old.updated_at;
    end if;
  end if;
  if new.deleted then
    new.data := null;
  end if;
  new.synced_at := clock_timestamp();
  return new;
end $$;

do $$
declare t text; pol text;
begin
  foreach t in array array[
    'tasks','projects','project_folders','project_sections','labels','saved_filters','task_completions',
    'events','habits','habit_completions','note_folders','notes','budget_categories','finance_transactions',
    'budgets','savings_goals','goals','notifications','activity_log']
  loop
    -- Replace every existing policy, whatever its name (see the note at the preferences table).
    if to_regclass('public.' || t) is not null then
      for pol in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
        execute format('drop policy %I on public.%I', pol, t);
      end loop;
    end if;
    execute format($f$
      create table if not exists public.%1$I (
        id uuid primary key,
        user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
        data jsonb,
        deleted boolean not null default false,
        updated_at timestamptz not null default now(),
        synced_at timestamptz not null default clock_timestamp()
      );
      -- Columns that older or hand-made versions of the table may lack (types were checked above).
      alter table public.%1$I add column if not exists data jsonb;
      alter table public.%1$I add column if not exists deleted boolean not null default false;
      alter table public.%1$I add column if not exists updated_at timestamptz not null default now();
      alter table public.%1$I add column if not exists synced_at timestamptz not null default clock_timestamp();
      create index if not exists %1$s_user_synced on public.%1$I (user_id, synced_at);
      alter table public.%1$I enable row level security;

      drop trigger if exists %1$s_touch on public.%1$I;
      drop trigger if exists %1$s_guard on public.%1$I;
      create trigger %1$s_guard before insert or update on public.%1$I
        for each row execute function public.dayflow_guard_row();

      create policy "own rows select" on public.%1$I for select to authenticated
        using ((select auth.uid()) = user_id);
      create policy "own rows insert" on public.%1$I for insert to authenticated
        with check ((select auth.uid()) = user_id);
      create policy "own rows update" on public.%1$I for update to authenticated
        using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

      revoke all on table public.%1$I from public, anon, authenticated;
      grant select, insert, update on table public.%1$I to authenticated;
    $f$, t);

    if not exists (select 1 from pg_constraint where conname = t || '_data_size') then
      execute format('alter table public.%I add constraint %I check (data is null or octet_length(data::text) <= 262144) not valid', t, t || '_data_size');
    end if;

    if exists (select 1 from pg_publication where pubname = 'supabase_realtime' and not puballtables)
       and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

create index if not exists tasks_parent on public.tasks ((data->>'parentId'));
create index if not exists tasks_project on public.tasks ((data->>'projectId'));

-- ---------------------------------------------------------------- unused, broken view
-- schema.sql v1 created a view public.profiles joining auth.users, which signed-in users may not read,
-- so every query to it failed. Drop it only if it is exactly that view: a "profiles" table or view
-- belonging to anything else is left untouched.
do $$ begin
  if exists (select 1 from pg_views where schemaname = 'public' and viewname = 'profiles'
             and definition ilike '%preferences%' and definition ilike '%auth.users%' and definition ilike '%display_name%') then
    drop view public.profiles;
  end if;
end $$;

-- ---------------------------------------------------------------- account deletion
-- Removes the caller's rows and auth user. Nobody can delete anyone else's account.
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); t text;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  -- Remove the rows explicitly as well: an older or hand-made table may have no ON DELETE CASCADE
  -- (rows would be left behind) or a restricting foreign key (the account could not be deleted).
  foreach t in array array[
    'preferences','tasks','projects','project_folders','project_sections','labels','saved_filters','task_completions',
    'events','habits','habit_completions','note_folders','notes','budget_categories','finance_transactions',
    'budgets','savings_goals','goals','notifications','activity_log']
  loop
    execute format('delete from public.%I where user_id = $1', t) using me;
  end loop;
  delete from auth.users where id = me;
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

commit;
