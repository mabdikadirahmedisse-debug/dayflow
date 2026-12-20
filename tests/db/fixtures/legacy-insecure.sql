-- An existing project set up by hand, with the kind of mistakes the migration must repair:
--  * a permissive "read everything" policy (dashboard template) and an anon insert policy on tasks,
--  * notes without row-level security at all,
--  * user_id foreign keys WITHOUT on delete cascade (default NO ACTION blocks deleting the user),
--  * a grant to PUBLIC.
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'a@example.test'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'b@example.test');

create table public.tasks (
  id uuid primary key,
  user_id uuid not null references auth.users(id),
  data jsonb, deleted boolean not null default false,
  updated_at timestamptz not null default now(), synced_at timestamptz not null default now()
);
alter table public.tasks enable row level security;
create policy "Enable read access for all users" on public.tasks for select using (true);
create policy "anyone can insert" on public.tasks for insert to anon with check (true);
grant select on public.tasks to public;

create table public.notes (
  id uuid primary key,
  user_id uuid not null references auth.users(id),
  data jsonb, deleted boolean not null default false,
  updated_at timestamptz not null default now(), synced_at timestamptz not null default now()
);

create table public.preferences (user_id uuid primary key references auth.users(id), prefs jsonb not null default '{}');
create policy "prefs open" on public.preferences for all using (true) with check (true);

insert into public.tasks (id, user_id, data) values
  ('aaaa0000-0000-0000-0000-0000000000a1', 'aaaaaaaa-0000-0000-0000-000000000001', '{"title":"A private task"}'),
  ('bbbb0000-0000-0000-0000-0000000000b1', 'bbbbbbbb-0000-0000-0000-000000000002', '{"title":"B private task"}');
insert into public.notes (id, user_id, data) values
  ('aaaa0000-0000-0000-0000-0000000000a2', 'aaaaaaaa-0000-0000-0000-000000000001', '{"title":"A note"}');
insert into public.preferences (user_id, prefs) values ('aaaaaaaa-0000-0000-0000-000000000001', '{"theme":"light"}');
