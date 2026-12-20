-- Minimal stand-in for the parts of Supabase that DAYFLOW's SQL depends on, so the migration
-- can be tested in a throwaway local PostgreSQL. This is NOT Supabase: it emulates the auth
-- schema, auth.uid(), the anon/authenticated roles, Supabase's default table grants and the
-- realtime publication. It is used only by tests/db/run.sh.
-- Roles are cluster-wide, so create them only once per test cluster.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end $$;
grant usage on schema public to anon, authenticated;
-- Supabase grants every new public table to anon and authenticated by default; RLS is what protects it.
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on functions to anon, authenticated;

create schema auth;
grant usage on schema auth to anon, authenticated;
create table auth.users (
  id uuid primary key,
  email text,
  created_at timestamptz not null default now()
);
-- Same definition style as Supabase: the user id comes from the request's JWT "sub" claim.
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant execute on function auth.uid() to anon, authenticated;

create publication supabase_realtime;
