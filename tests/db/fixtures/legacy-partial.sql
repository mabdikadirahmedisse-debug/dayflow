-- A hand-made/older table: right types, but missing DAYFLOW's sync columns. Holds a real row.
create table public.tasks (id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade, data jsonb);
insert into auth.users (id, email) values ('aaaaaaaa-0000-0000-0000-000000000001', 'a@example.test');
insert into public.tasks (id, user_id, data) values ('11111111-0000-0000-0000-0000000000aa', 'aaaaaaaa-0000-0000-0000-000000000001', '{"title":"legacy row"}');
create table public.preferences (user_id uuid primary key references auth.users(id) on delete cascade);
