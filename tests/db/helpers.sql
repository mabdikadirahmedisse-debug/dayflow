-- Tiny assertion helpers for the DB tests (created by the superuser, callable by every role).
create schema t;
grant usage on schema t to public;
create function t.eq(actual anyelement, expected anyelement, msg text) returns void language plpgsql as $$
begin
  if actual is distinct from expected then raise exception 'FAIL: % (expected %, got %)', msg, expected, actual; end if;
  raise notice 'ok - %', msg;
end $$;
create function t.ok(cond boolean, msg text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: %', msg; end if;
  raise notice 'ok - %', msg;
end $$;
create function t.throws(sql text, msg text) returns void language plpgsql as $$
begin
  begin execute sql;
  exception when others then raise notice 'ok - % (error: %)', msg, sqlerrm; return;
  end;
  raise exception 'FAIL: % (statement succeeded but should have failed)', msg;
end $$;
grant execute on all functions in schema t to public;
-- Signs in as a user for the rest of the session, like PostgREST does per request.
create function t.login(u uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub', coalesce(u::text, ''), false)
$$;
grant execute on function t.login(uuid) to public;
