-- Run with: npx supabase test db   (requires `supabase start`). NOT executed during authoring (no Postgres available).
BEGIN;
SELECT plan(13);

-- Fixtures: two owners, two restaurants, one product each
INSERT INTO auth.users (id, instance_id, aud, role, email) VALUES
  ('aaaaaaaa-0000-4000-8000-00000000000a', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner-a@test.dev'),
  ('bbbbbbbb-0000-4000-8000-00000000000b', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner-b@test.dev'),
  ('cccccccc-0000-4000-8000-00000000000c', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'diner@test.dev');
INSERT INTO public.restaurants (id, owner_id, name, slug) VALUES
  ('a0000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-00000000000a', 'Resto A', 'resto-a'),
  ('b0000000-0000-4000-8000-000000000002', 'bbbbbbbb-0000-4000-8000-00000000000b', 'Resto B', 'resto-b');
INSERT INTO public.menu_products (id, restaurant_id, name, category, price) VALUES
  ('a1000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'Soup A', 'Starters', 5.00),
  ('b1000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000002', 'Soup B', 'Starters', 7.00);

-- Guests
SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT * FROM public.restaurants$$, '42501', NULL, 'anon cannot read restaurants table');
SELECT throws_ok($$SELECT public.record_qr_scan('a0000000-0000-4000-8000-000000000001', NULL, gen_random_uuid())$$, '42501', NULL, 'anon cannot call record_qr_scan');
SELECT throws_ok($$SELECT * FROM public.request_limits$$, '42501', NULL, 'anon cannot read request_limits');
SELECT throws_ok($$SELECT * FROM public.place_guest_order('resto-a', NULL, 'T1', 'Guest Name', '[{"id":"a1000000-0000-4000-8000-000000000001","quantity":20},{"id":"a1000000-0000-4000-8000-000000000001","quantity":20}]'::jsonb, NULL)$$, 'P0001', 'Invalid order item', 'guest duplicate cart lines cannot bypass the quantity cap');
RESET ROLE;

-- Restaurant isolation (owner A)
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-00000000000a","role":"authenticated"}', true);
SELECT is((SELECT count(*)::int FROM public.restaurants), 1, 'owner A sees only own restaurant');
SELECT throws_ok($$INSERT INTO public.shifts (restaurant_id, user_id) VALUES ('a0000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-00000000000a')$$, '42501', NULL, 'shifts are written only through open_shift/close_shift RPCs');
SELECT throws_ok($$UPDATE public.restaurant_staff SET email = 'x@test.dev'$$, '42501', NULL, 'staff rows cannot be updated directly');
UPDATE public.menu_products SET price = 1 WHERE id = 'b1000000-0000-4000-8000-000000000002';
RESET ROLE;
SELECT is((SELECT price FROM public.menu_products WHERE id = 'b1000000-0000-4000-8000-000000000002'), 7.00::numeric, 'owner A cannot change restaurant B prices');

-- Server-side pricing + idempotency (diner)
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"cccccccc-0000-4000-8000-00000000000c","role":"authenticated"}', true);
CREATE TEMP TABLE r1 AS SELECT public.place_order('a0000000-0000-4000-8000-000000000001',
  '[{"id":"a1000000-0000-4000-8000-000000000001","quantity":2,"price":0.01}]'::jsonb, 'T1', 'dddddddd-0000-4000-8000-0000000000d1') AS n;
CREATE TEMP TABLE r2 AS SELECT public.place_order('a0000000-0000-4000-8000-000000000001',
  '[{"id":"a1000000-0000-4000-8000-000000000001","quantity":2}]'::jsonb, 'T1', 'dddddddd-0000-4000-8000-0000000000d1') AS n;
GRANT ALL ON r1, r2 TO PUBLIC;
SELECT is((SELECT n FROM r1), (SELECT n FROM r2), 'same request_key returns the same order');
SELECT is((SELECT total FROM public.orders WHERE number = (SELECT n FROM r1)), 10.00::numeric, 'client-sent price is ignored (2 x 5.00)');
SELECT throws_ok($$SELECT public.place_order('a0000000-0000-4000-8000-000000000001', '[{"id":"b1000000-0000-4000-8000-000000000002","quantity":1}]'::jsonb, 'T1')$$, 'P0001', 'Item unavailable', 'cannot order another restaurant''s product');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM public.orders WHERE user_id = 'cccccccc-0000-4000-8000-00000000000c'), 1, 'exactly one order row created');

SELECT * FROM finish();
ROLLBACK;
