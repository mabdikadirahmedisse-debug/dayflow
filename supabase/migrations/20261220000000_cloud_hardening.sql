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
--   Functions  Creates or updates exactly three functions, all named dayflow_*:
--              public.dayflow_guard_preferences(), public.dayflow_guard_row() and
--              public.dayflow_delete_account() (signed-in users only; deletes only the caller's rows
--              and account). Each is marked with a DAYFLOW comment. A function with one of these
--              names that DAYFLOW did not create makes the migration stop. No other function is
--              created, replaced or removed (v1's public.touch_synced_at and public.delete_my_account,
--              if present, are left as they are).
--   Removed    Old v1 triggers <table>_touch, and the view public.profiles only if it is exactly the
--              view DAYFLOW v1 created (same definition, columns, dependencies and options) and
--              nothing depends on it. Any other "profiles" table or view is left alone.
--
-- Safety: before changing anything it checks that this is a Supabase project (auth.users, auth.uid())
-- and that every existing DAYFLOW-named object is a compatible DAYFLOW table: right kind, column
-- types, primary key, a data column, no extra required columns, no triggers from other apps, not a
-- partition, not owned by another role, no clashing type, and no foreign dayflow_* function. Any
-- problem stops it with a clear message. Everything runs in one transaction, with a 10-second lock
-- wait limit and a 5-minute statement limit: it applies completely or not at all. Running it again
-- changes nothing further.

begin;
-- Give up instead of queueing behind app traffic; a timeout rolls everything back.
set local lock_timeout = '10s';
set local statement_timeout = '5min';

-- ---------------------------------------------------------------- compatibility check (changes nothing)
-- If a DAYFLOW table already exists with a shape this migration can't safely upgrade, stop here.
-- The whole migration runs in one transaction, so stopping means nothing at all was changed.
do $$
declare
  t text; f text; fn regprocedure; col record; problems text[] := '{}';
  dayflow constant text[] := array['preferences',
    'tasks','projects','project_folders','project_sections','labels','saved_filters','task_completions',
    'events','habits','habit_completions','note_folders','notes','budget_categories','finance_transactions',
    'budgets','savings_goals','goals','notifications','activity_log'];
  known_cols constant text[] := array['id','user_id','data','deleted','updated_at','synced_at','display_name','prefs'];
  expected_types constant jsonb := '{"id":"uuid","user_id":"uuid","data":"jsonb","deleted":"boolean","updated_at":"timestamp with time zone","synced_at":"timestamp with time zone"}';
begin
  -- Supabase pieces DAYFLOW depends on.
  if to_regclass('auth.users') is null or to_regprocedure('auth.uid()') is null then
    problems := problems || 'auth.users or auth.uid() is missing, so this is not a Supabase project database'::text;
  end if;
  -- The three dayflow_* functions may be replaced only if DAYFLOW created them: marked with the DAYFLOW
  -- comment, or (an unmarked guard from an earlier version of this migration) used only by DAYFLOW
  -- guard triggers on DAYFLOW tables.
  foreach f in array array['dayflow_guard_preferences()', 'dayflow_guard_row()', 'dayflow_delete_account()'] loop
    fn := to_regprocedure('public.' || f);
    continue when fn is null;
    continue when coalesce(obj_description(fn, 'pg_proc'), '') like 'DAYFLOW-managed%';
    continue when f <> 'dayflow_delete_account()'
      and exists (select 1 from pg_trigger g where g.tgfoid = fn)
      and not exists (
        select 1 from pg_trigger g join pg_class c on c.oid = g.tgrelid
        where g.tgfoid = fn and not (c.relnamespace = 'public'::regnamespace and c.relname = any(dayflow) and g.tgname = c.relname || '_guard'));
    problems := problems || format('function public.%s exists but was not created by DAYFLOW', f);
  end loop;
  foreach t in array dayflow loop
    -- A type with a DAYFLOW table name that isn't that table's own row type would block CREATE TABLE.
    if exists (select 1 from pg_type y where y.typnamespace = 'public'::regnamespace and y.typname = t
               and (y.typrelid = 0 or y.typrelid is distinct from to_regclass('public.' || t))) then
      problems := problems || format('a type named public.%s already exists', t);
    end if;
    continue when to_regclass('public.' || t) is null;
    if (select c.relkind from pg_class c where c.oid = ('public.' || t)::regclass) in ('r', 'p') then
      if (select c.relispartition from pg_class c where c.oid = ('public.' || t)::regclass)
         or exists (select 1 from pg_inherits i where i.inhrelid = ('public.' || t)::regclass or i.inhparent = ('public.' || t)::regclass) then
        problems := problems || format('public.%s is part of a partitioned or inherited table set', t);
      end if;
      if not pg_has_role(current_user, (select c.relowner from pg_class c where c.oid = ('public.' || t)::regclass), 'MEMBER') then
        problems := problems || format('public.%s is owned by another role (%s)', t,
          (select pg_get_userbyid(c.relowner) from pg_class c where c.oid = ('public.' || t)::regclass));
      end if;
      if exists (select 1 from pg_trigger g where g.tgrelid = ('public.' || t)::regclass and not g.tgisinternal
                 and g.tgname not in (t || '_guard', t || '_touch')) then
        problems := problems || format('public.%s has triggers DAYFLOW did not create (%s)', t,
          (select string_agg(g.tgname, ', ') from pg_trigger g where g.tgrelid = ('public.' || t)::regclass and not g.tgisinternal
             and g.tgname not in (t || '_guard', t || '_touch')));
      end if;
      if exists (select 1 from information_schema.columns ic where ic.table_schema = 'public' and ic.table_name = t
                 and ic.is_nullable = 'NO' and ic.column_default is null and ic.is_identity = 'NO' and ic.is_generated = 'NEVER'
                 and not ic.column_name = any(known_cols)) then
        problems := problems || format('public.%s has required columns DAYFLOW does not fill (%s)', t,
          (select string_agg(ic.column_name, ', ') from information_schema.columns ic where ic.table_schema = 'public' and ic.table_name = t
             and ic.is_nullable = 'NO' and ic.column_default is null and ic.is_identity = 'NO' and ic.is_generated = 'NEVER'
             and not ic.column_name = any(known_cols)));
      end if;
    end if;
  end loop;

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
  if to_regclass('public.preferences') is not null then
    if (select c.relkind from pg_class c where c.oid = 'public.preferences'::regclass) not in ('r', 'p') then
      problems := problems || 'public.preferences exists but is not a table'::text;
    else
      if not exists (
           select 1 from information_schema.columns where table_schema = 'public' and table_name = 'preferences' and column_name = 'user_id' and data_type = 'uuid') then
        problems := problems || 'public.preferences has no uuid user_id column'::text;
      elsif not exists (
           select 1 from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
           where i.indrelid = 'public.preferences'::regclass and i.indisunique and i.indnatts = 1 and a.attname = 'user_id') then
        problems := problems || 'public.preferences.user_id is not unique (needs a primary key)'::text;
      end if;
      for col in select column_name, data_type from information_schema.columns where table_schema = 'public' and table_name = 'preferences'
                 and column_name in ('display_name', 'prefs', 'updated_at') loop
        if col.data_type <> (('{"display_name":"text","prefs":"jsonb","updated_at":"timestamp with time zone"}'::jsonb) ->> col.column_name) then
          problems := problems || format('public.preferences.%s is %s (expected %s)', col.column_name, col.data_type,
            ('{"display_name":"text","prefs":"jsonb","updated_at":"timestamp with time zone"}'::jsonb) ->> col.column_name);
        end if;
      end loop;
    end if;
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

comment on function public.dayflow_guard_preferences() is 'DAYFLOW-managed function (migration 20261220000000). Safe for DAYFLOW to replace.';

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
  if not exists (select 1 from pg_constraint where conname = 'preferences_prefs_size' and conrelid = 'public.preferences'::regclass) then
    alter table public.preferences add constraint preferences_prefs_size
      check (octet_length(prefs::text) <= 65536) not valid;
  end if;
end $$;

-- ---------------------------------------------------------------- collection tables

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
comment on function public.dayflow_guard_row() is 'DAYFLOW-managed function (migration 20261220000000). Safe for DAYFLOW to replace.';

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

    if not exists (select 1 from pg_constraint where conname = t || '_data_size' and conrelid = ('public.' || t)::regclass) then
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
-- so every query to it failed. It is dropped only if ALL of these hold, so an unrelated view is never
-- dropped (if any check fails the view is simply left in place):
--   * it is a view whose definition, with whitespace removed, is exactly v1's;
--   * its columns are exactly id, display_name, email, created_at;
--   * it depends on exactly public.preferences and auth.users;
--   * it has v1's option security_invoker=true and no other options;
--   * no other view, rule or function depends on it.
do $$
declare v oid := to_regclass('public.profiles');
begin
  if v is null or (select relkind from pg_class where oid = v) <> 'v' then return; end if;
  if lower(regexp_replace(replace(pg_get_viewdef(v), 'public.', ''), '\s+', '', 'g'))
       <> 'selectp.user_idasid,p.display_name,u.email,u.created_atfrom(preferencespjoinauth.usersuon((u.id=p.user_id)));' then return; end if;
  if (select array_agg(attname::text order by attnum) from pg_attribute where attrelid = v and attnum > 0 and not attisdropped)
       is distinct from array['id','display_name','email','created_at'] then return; end if;
  if (select array_agg(distinct d.refobjid::regclass::text order by d.refobjid::regclass::text)
        from pg_rewrite r join pg_depend d on d.classid = 'pg_rewrite'::regclass and d.objid = r.oid
        where r.ev_class = v and d.refclassid = 'pg_class'::regclass and d.refobjid <> v)
       is distinct from array['auth.users','preferences'] then return; end if;
  if (select reloptions from pg_class where oid = v) is distinct from array['security_invoker=true'] then return; end if;
  if exists (select 1 from pg_depend d where d.refclassid = 'pg_class'::regclass and d.refobjid = v
             and not (d.classid = 'pg_rewrite'::regclass and d.objid in (select oid from pg_rewrite where ev_class = v))
             and d.deptype <> 'i') then return; end if;
  execute 'drop view public.profiles';
end $$;

-- ---------------------------------------------------------------- account deletion
-- Removes the caller's rows and auth user. Nobody can delete anyone else's account.
-- (v1's public.delete_my_account, if present, is not touched: it only ever deletes the caller.)
create or replace function public.dayflow_delete_account() returns void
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
comment on function public.dayflow_delete_account() is 'DAYFLOW-managed function (migration 20261220000000). Safe for DAYFLOW to replace.';
revoke all on function public.dayflow_delete_account() from public, anon;
grant execute on function public.dayflow_delete_account() to authenticated;

commit;
