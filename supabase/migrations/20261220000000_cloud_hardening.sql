-- DAYFLOW migration: cloud hardening (2026-12-20)
--
-- Safe whether or not supabase/schema.sql was run before:
--   * on an empty project it creates every table it needs;
--   * on a project that already has the v1 schema it upgrades it in place.
-- It can be run more than once.
--
-- Non-destructive: no table, column or row is deleted or rewritten. The only object dropped is
-- the unused public.profiles view (a view stores no data). Policies and triggers are replaced.
-- The new size limits are added NOT VALID, so rows that already exist are never checked or rejected.
--
-- What it changes:
--   1. Conflict handling on the server: an update older than the stored row is ignored ("newest
--      edit wins" per record), and the row is re-sent to the device that sent the stale copy.
--   2. Clock-skew protection: timestamps more than 5 minutes in the future are clamped.
--   3. Tombstones: deleted rows never keep their data.
--   4. Abuse protection: per-row size limits.
--   5. Tighter access: policies apply to signed-in users only; anonymous visitors have no table
--      access; rows can't change owner; the app can't hard-delete rows (it uses tombstones).
--   6. Fixed search_path on every function (Supabase security advisor recommendation).
--   7. Removes the broken public.profiles view (the app does not use it).

begin;

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- preferences (one row per user)
create table if not exists public.preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  prefs jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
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

drop policy if exists "own preferences" on public.preferences;
drop policy if exists "own preferences select" on public.preferences;
drop policy if exists "own preferences insert" on public.preferences;
drop policy if exists "own preferences update" on public.preferences;
create policy "own preferences select" on public.preferences for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "own preferences insert" on public.preferences for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "own preferences update" on public.preferences for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

revoke all on table public.preferences from anon;
revoke all on table public.preferences from authenticated;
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
declare t text;
begin
  foreach t in array array[
    'tasks','projects','project_folders','project_sections','labels','saved_filters','task_completions',
    'events','habits','habit_completions','note_folders','notes','budget_categories','finance_transactions',
    'budgets','savings_goals','goals','notifications']
  loop
    execute format($f$
      create table if not exists public.%1$I (
        id uuid primary key,
        user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
        data jsonb,
        deleted boolean not null default false,
        updated_at timestamptz not null default now(),
        synced_at timestamptz not null default clock_timestamp()
      );
      create index if not exists %1$s_user_synced on public.%1$I (user_id, synced_at);
      alter table public.%1$I enable row level security;

      drop trigger if exists %1$s_touch on public.%1$I;
      drop trigger if exists %1$s_guard on public.%1$I;
      create trigger %1$s_guard before insert or update on public.%1$I
        for each row execute function public.dayflow_guard_row();

      drop policy if exists "own rows" on public.%1$I;
      drop policy if exists "own rows select" on public.%1$I;
      drop policy if exists "own rows insert" on public.%1$I;
      drop policy if exists "own rows update" on public.%1$I;
      create policy "own rows select" on public.%1$I for select to authenticated
        using ((select auth.uid()) = user_id);
      create policy "own rows insert" on public.%1$I for insert to authenticated
        with check ((select auth.uid()) = user_id);
      create policy "own rows update" on public.%1$I for update to authenticated
        using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

      revoke all on table public.%1$I from anon;
      revoke all on table public.%1$I from authenticated;
      grant select, insert, update on table public.%1$I to authenticated;
    $f$, t);

    if not exists (select 1 from pg_constraint where conname = t || '_data_size') then
      execute format('alter table public.%I add constraint %I check (data is null or octet_length(data::text) <= 262144) not valid', t, t || '_data_size');
    end if;

    if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
       and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

create index if not exists tasks_parent on public.tasks ((data->>'parentId'));
create index if not exists tasks_project on public.tasks ((data->>'projectId'));

-- ---------------------------------------------------------------- unused, broken view
-- It joined auth.users, which signed-in users may not read, so every query to it failed.
drop view if exists public.profiles;

-- ---------------------------------------------------------------- account deletion
-- Removes the caller's auth user; ON DELETE CASCADE removes every row they own.
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  delete from auth.users where id = me;
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

commit;
