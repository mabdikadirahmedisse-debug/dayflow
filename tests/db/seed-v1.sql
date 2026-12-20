-- Data written under the v1 schema, before the migration. The migration must keep it intact.
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'a@example.test'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'b@example.test');
insert into public.tasks (id, user_id, data, updated_at) values
  ('11111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', '{"title":"A existing task"}', '2026-12-01T10:00:00Z'),
  ('22222222-0000-0000-0000-000000000002', 'bbbbbbbb-0000-0000-0000-000000000002', '{"title":"B existing task"}', '2026-12-01T10:00:00Z');
insert into public.preferences (user_id, display_name, prefs, updated_at) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'Alice', '{"onboarded":true}', '2026-12-01T10:00:00Z');
-- An oversized row that existed before the size limit: it must not block the migration.
insert into public.notes (id, user_id, data) values
  ('33333333-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000001', jsonb_build_object('body', repeat('x', 300000)));
