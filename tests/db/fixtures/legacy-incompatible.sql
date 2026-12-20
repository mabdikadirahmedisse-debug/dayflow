-- An incompatible table (text ids, no owner column). The migration must refuse and change nothing.
create table public.tasks (id text primary key, title text);
insert into public.tasks values ('t1', 'keep me');
