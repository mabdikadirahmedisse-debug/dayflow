-- DAYFLOW database schema for Supabase (free tier) / PostgreSQL.
-- Run once in the Supabase SQL editor. Every table is protected by row-level security:
-- a signed-in user can only read and write rows where user_id = auth.uid().
--
-- Design: each collection has its own table. Rows carry the record as JSONB (`data`) so the
-- offline-first client can sync any record shape with idempotent upserts keyed by client UUID.
-- `deleted` rows are tombstones so deletions propagate to every device.
-- `synced_at` is set by the server and is the pull cursor (immune to device clock skew).

create extension if not exists pgcrypto;

create table if not exists public.preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  prefs jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.preferences enable row level security;
drop policy if exists "own preferences" on public.preferences;
create policy "own preferences" on public.preferences for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- profiles view (display name + email) for convenience
create or replace view public.profiles with (security_invoker = true) as
  select p.user_id as id, p.display_name, u.email, u.created_at
  from public.preferences p join auth.users u on u.id = p.user_id;

create or replace function public.touch_synced_at() returns trigger language plpgsql as $$
begin new.synced_at := clock_timestamp(); return new; end $$;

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
      drop policy if exists "own rows" on public.%1$I;
      create policy "own rows" on public.%1$I for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
      drop trigger if exists %1$s_touch on public.%1$I;
      create trigger %1$s_touch before insert or update on public.%1$I for each row execute function public.touch_synced_at();
    $f$, t);
    begin execute format('alter publication supabase_realtime add table public.%I', t); exception when others then null; end;
  end loop;
end $$;

-- Task/label relationship and subtasks are stored inside task records
-- (data->'labelIds', data->'parentId'). Helpful indexes for server-side queries:
create index if not exists tasks_parent on public.tasks ((data->>'parentId'));
create index if not exists tasks_project on public.tasks ((data->>'projectId'));

-- Account deletion (called by the app). Removes the auth user; ON DELETE CASCADE removes every row.
create or replace function public.delete_my_account() returns void
language sql security definer set search_path = public as $$
  delete from auth.users where id = auth.uid();
$$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
