-- StampFlow 2026-12-24: Ready status persistence, owner delete restaurant,
-- shift-closed order blocking.
-- Root cause of "Ready reverts": the UI updated optimistically and a
-- failed/stale workspace refetch (every 3s) restored the old Preparing
-- status, so a server-side failure looked like success then reverted.
-- Status changes now go through RPCs that RETURN the saved status; the
-- client verifies it and rolls back + shows the error on failure.
--
-- Live-DB audit (2026-12-24, second fix): re-running this migration
-- still failed with a missing deletion-log table
-- (public.user_deletion_log / public.account_deletion_log do not exist
-- on the hosted project, and neither do public.notifications or
-- public.shift_assignments). EVERY table reference in this file is now
-- guarded, so the migration is idempotent and applies cleanly whether
-- or not any optional table exists:
--   * admin_notifications -- created only if absent; adapted only if it
--     is a real table (relkind r/p); indexes/RLS/grants only then, and
--     grants only to roles that exist.
--   * orders / restaurants -- column additions only if the table
--     exists (to_regclass + relkind check).
--   * shifts -- read only via dynamic SQL after to_regclass AND
--     restaurant_id/status column checks; missing => shift closed.
--   * audit_logs -- written only via dynamic SQL after to_regclass AND
--     column checks; failures there never block an order update.
--   * storage.objects / storage.foldername -- dynamic SQL only after
--     to_regclass('storage.objects') and column checks.
--   * notifications / shift_assignments / account_deletion_log /
--     user_deletion_log -- never referenced statically; rows deleted
--     only via dynamic SQL when the table AND a uuid restaurant_id
--     (or shift_id for shift_assignments) column actually exist.
--   * every other public table with a uuid restaurant_id column --
--     discovered from information_schema at delete time (existing
--     BASE TABLEs only) and deleted via dynamic SQL; a table whose
--     trigger/policy references a missing table (e.g.
--     user_deletion_log) is reported by name instead of aborting the
--     whole delete with a bare "relation does not exist".
--   * auth.uid() / is_restaurant_member / waiter_device_staff --
--     checked with to_regprocedure and called via dynamic SQL.
--   * RPCs/triggers that need orders/restaurants are created only when
--     those tables and the columns they use exist; otherwise a NOTICE
--     is raised and the rest of the migration still applies.
-- Re-running the whole file is a no-op apart from re-asserting the
-- same functions, trigger, columns, indexes and grants.

-- 0) Adapt admin_notifications (create if missing, add missing cols) --
DO $mig$
DECLARE v_kind "char";
BEGIN
  SELECT relkind INTO v_kind FROM pg_class
   WHERE oid = to_regclass('public.admin_notifications');
  IF v_kind IS NULL THEN
    EXECUTE $ddl$
      CREATE TABLE public.admin_notifications (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        kind text NOT NULL DEFAULT 'signup',
        title text NOT NULL DEFAULT '',
        detail text NOT NULL DEFAULT '',
        actor_user_id uuid,
        actor_email text NOT NULL DEFAULT '',
        restaurant_id uuid,
        restaurant_name text,
        dedupe_key text,
        created_at timestamptz NOT NULL DEFAULT now(),
        read_at timestamptz,
        telegram_sent_at timestamptz,
        telegram_suppressed_at timestamptz
      )
    $ddl$;
  ELSIF v_kind IN ('r', 'p') THEN
    EXECUTE $ddl$
      ALTER TABLE public.admin_notifications
        ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'signup',
        ADD COLUMN IF NOT EXISTS title text NOT NULL DEFAULT '',
        ADD COLUMN IF NOT EXISTS detail text NOT NULL DEFAULT '',
        ADD COLUMN IF NOT EXISTS actor_user_id uuid,
        ADD COLUMN IF NOT EXISTS actor_email text NOT NULL DEFAULT '',
        ADD COLUMN IF NOT EXISTS restaurant_id uuid,
        ADD COLUMN IF NOT EXISTS restaurant_name text,
        ADD COLUMN IF NOT EXISTS dedupe_key text,
        ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
        ADD COLUMN IF NOT EXISTS read_at timestamptz,
        ADD COLUMN IF NOT EXISTS telegram_sent_at timestamptz,
        ADD COLUMN IF NOT EXISTS telegram_suppressed_at timestamptz
    $ddl$;
  ELSE
    RAISE NOTICE 'public.admin_notifications exists but is not a table (relkind %); skipping', v_kind;
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'admin_notifications'
               AND column_name = 'created_at') THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS admin_notifications_created_idx
               ON public.admin_notifications (created_at DESC)';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'admin_notifications'
               AND column_name = 'dedupe_key') THEN
    BEGIN
      EXECUTE 'CREATE UNIQUE INDEX IF NOT EXISTS admin_notifications_dedupe_key_idx
                 ON public.admin_notifications (dedupe_key) WHERE dedupe_key IS NOT NULL';
    EXCEPTION WHEN unique_violation OR duplicate_table OR undefined_column THEN NULL;
    END;
  END IF;
  EXECUTE 'ALTER TABLE public.admin_notifications ENABLE ROW LEVEL SECURITY';
  EXECUTE 'REVOKE ALL ON public.admin_notifications FROM PUBLIC';
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON public.admin_notifications FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON public.admin_notifications FROM authenticated';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'GRANT ALL ON public.admin_notifications TO service_role';
  END IF;
END $mig$;

-- Columns this migration reads/writes, added only if the live table
-- exists and predates them (no-op when already present or absent).
DO $mig$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class
             WHERE oid = to_regclass('public.orders') AND relkind IN ('r', 'p')) THEN
    EXECUTE $ddl$
      ALTER TABLE public.orders
        ADD COLUMN IF NOT EXISTS shift_id uuid,
        ADD COLUMN IF NOT EXISTS prep_minutes integer,
        ADD COLUMN IF NOT EXISTS accepted_at timestamptz,
        ADD COLUMN IF NOT EXISTS ready_at timestamptz,
        ADD COLUMN IF NOT EXISTS completed_at timestamptz,
        ADD COLUMN IF NOT EXISTS cancel_reason text,
        ADD COLUMN IF NOT EXISTS cancelled_at timestamptz
    $ddl$;
  ELSE
    RAISE NOTICE 'public.orders missing or not a table; skipping order columns';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class
             WHERE oid = to_regclass('public.restaurants') AND relkind IN ('r', 'p')) THEN
    EXECUTE $ddl$
      ALTER TABLE public.restaurants
        ADD COLUMN IF NOT EXISTS address text,
        ADD COLUMN IF NOT EXISTS welcome_title text,
        ADD COLUMN IF NOT EXISTS reward_days integer,
        ADD COLUMN IF NOT EXISTS review_url text,
        ADD COLUMN IF NOT EXISTS opening_hours text,
        ADD COLUMN IF NOT EXISTS phone text,
        ADD COLUMN IF NOT EXISTS privacy_policy text,
        ADD COLUMN IF NOT EXISTS terms text,
        ADD COLUMN IF NOT EXISTS assistant_enabled boolean,
        ADD COLUMN IF NOT EXISTS referral_minimum numeric,
        ADD COLUMN IF NOT EXISTS referral_days integer,
        ADD COLUMN IF NOT EXISTS referral_max integer,
        ADD COLUMN IF NOT EXISTS language text
    $ddl$;
  ELSE
    RAISE NOTICE 'public.restaurants missing or not a table; skipping restaurant columns';
  END IF;
END $mig$;

-- 1) Open-shift helper -------------------------------------------------
-- shifts is read only dynamically, after table + column checks.
CREATE OR REPLACE FUNCTION public.restaurant_shift_open(rid uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $body$
DECLARE v_open boolean := false;
BEGIN
  IF to_regclass('public.shifts') IS NULL THEN RETURN false; END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'shifts'
                   AND column_name IN ('restaurant_id', 'status')
                 GROUP BY table_name HAVING count(*) = 2) THEN
    RETURN false;
  END IF;
  EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.shifts s
            WHERE s.restaurant_id = $1 AND s.status = ''open'')'
    INTO v_open USING rid;
  RETURN coalesce(v_open, false);
EXCEPTION WHEN undefined_table OR undefined_column THEN
  RETURN false;
END $body$;
DO $mig$
BEGIN
  EXECUTE 'REVOKE ALL ON FUNCTION public.restaurant_shift_open(uuid) FROM PUBLIC';
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.restaurant_shift_open(uuid) TO anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.restaurant_shift_open(uuid) TO authenticated';
  END IF;
END $mig$;

-- 2) Customer/guest orders blocked while shift closed ------------------
-- POS sales carry shift_id (already validated open); customer and guest
-- orders have shift_id NULL and require some open shift in the cafe.
CREATE OR REPLACE FUNCTION public.orders_shift_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $body$
BEGIN
  IF NEW.shift_id IS NULL AND NOT public.restaurant_shift_open(NEW.restaurant_id) THEN
    RAISE EXCEPTION 'Cafe is closed. Orders open when staff open the shift.';
  END IF;
  RETURN NEW;
END $body$;

-- Accepting (Pending -> Preparing) is order processing: needs open shift.
-- Ready/Completed/Cancelled stay allowed so existing orders can finish.
-- audit_logs is written only dynamically after table + column checks,
-- and an audit failure never blocks the status change itself.
CREATE OR REPLACE FUNCTION public.order_status_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $body$
DECLARE v_uid uuid;
BEGIN
  IF NEW.status = OLD.status THEN RETURN NEW; END IF;
  IF OLD.status IN ('Completed', 'Cancelled') THEN
    RAISE EXCEPTION 'Final orders cannot be reopened';
  END IF;
  IF NOT (
    (OLD.status IN ('Pending', 'Confirmed') AND NEW.status = 'Cancelled')
    OR (OLD.status IN ('Pending', 'Confirmed') AND NEW.status = 'Preparing'
        AND NEW.prep_minutes IS NOT NULL AND NEW.accepted_at IS NOT NULL
        AND NEW.ready_at IS NOT NULL)
    OR (OLD.status = 'Preparing' AND NEW.status IN ('Ready', 'Cancelled'))
    OR (OLD.status = 'Ready' AND NEW.status IN ('Completed', 'Cancelled'))
  ) THEN
    RAISE EXCEPTION 'Order cannot move from % to %', OLD.status, NEW.status;
  END IF;
  IF NEW.status = 'Preparing' AND NOT public.restaurant_shift_open(NEW.restaurant_id) THEN
    RAISE EXCEPTION 'Shift is closed. Open the shift to accept orders.';
  END IF;
  IF NEW.status = 'Completed' THEN NEW.completed_at = now(); END IF;
  BEGIN
    IF to_regclass('public.audit_logs') IS NOT NULL
       AND EXISTS (SELECT 1 FROM information_schema.columns
                   WHERE table_schema = 'public' AND table_name = 'audit_logs'
                     AND column_name IN ('restaurant_id', 'actor_id', 'action', 'record_id')
                   GROUP BY table_name HAVING count(*) = 4) THEN
      IF to_regprocedure('auth.uid()') IS NOT NULL THEN
        EXECUTE 'SELECT auth.uid()' INTO v_uid;
      END IF;
      EXECUTE 'INSERT INTO public.audit_logs(restaurant_id, actor_id, action, record_id)
               VALUES ($1, $2, $3, $4)'
        USING NEW.restaurant_id, v_uid, 'Order status: ' || NEW.status, NEW.id;
    END IF;
  EXCEPTION WHEN undefined_table OR undefined_column OR undefined_function THEN
    NULL; -- audit is best-effort; never lose a status change over it
  END;
  RETURN NEW;
END $body$;

-- Attach both triggers only when public.orders and the columns the
-- trigger functions read actually exist. Idempotent on re-run.
DO $mig$
DECLARE v_cols integer;
BEGIN
  EXECUTE 'REVOKE ALL ON FUNCTION public.orders_shift_guard() FROM PUBLIC';
  EXECUTE 'REVOKE ALL ON FUNCTION public.order_status_guard() FROM PUBLIC';
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.orders_shift_guard() FROM anon';
    EXECUTE 'REVOKE ALL ON FUNCTION public.order_status_guard() FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.orders_shift_guard() FROM authenticated';
    EXECUTE 'REVOKE ALL ON FUNCTION public.order_status_guard() FROM authenticated';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class
                 WHERE oid = to_regclass('public.orders') AND relkind IN ('r', 'p')) THEN
    RAISE NOTICE 'public.orders missing or not a table; skipping order triggers';
    RETURN;
  END IF;
  SELECT count(*) INTO v_cols FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'orders'
     AND column_name IN ('id', 'restaurant_id', 'status', 'shift_id',
                         'prep_minutes', 'accepted_at', 'ready_at', 'completed_at');
  IF v_cols < 8 THEN
    RAISE NOTICE 'public.orders missing trigger columns (%/8); skipping order triggers', v_cols;
    RETURN;
  END IF;
  EXECUTE 'DROP TRIGGER IF EXISTS orders_shift_guard ON public.orders';
  EXECUTE 'CREATE TRIGGER orders_shift_guard BEFORE INSERT ON public.orders
             FOR EACH ROW EXECUTE FUNCTION public.orders_shift_guard()';
  IF NOT EXISTS (SELECT 1 FROM pg_trigger
                 WHERE tgrelid = to_regclass('public.orders')
                   AND tgname = 'order_status_guard' AND NOT tgisinternal) THEN
    EXECUTE 'CREATE TRIGGER order_status_guard BEFORE UPDATE ON public.orders
               FOR EACH ROW EXECUTE FUNCTION public.order_status_guard()';
  END IF;
END $mig$;

-- 3) Verified status update RPCs (return saved status) ------------------
-- Created only when public.orders + the columns used exist; helper
-- functions are checked with to_regprocedure and called dynamically.
DO $mig$
DECLARE v_cols integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_class
                 WHERE oid = to_regclass('public.orders') AND relkind IN ('r', 'p')) THEN
    RAISE NOTICE 'public.orders missing or not a table; skipping order status RPCs';
    RETURN;
  END IF;
  SELECT count(*) INTO v_cols FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'orders'
     AND column_name IN ('id', 'restaurant_id', 'status', 'cancel_reason', 'cancelled_at');
  IF v_cols < 5 THEN
    RAISE NOTICE 'public.orders missing RPC columns (%/5); skipping order status RPCs', v_cols;
    RETURN;
  END IF;

  EXECUTE $create$
    CREATE OR REPLACE FUNCTION public.update_order_status(oid uuid, new_status text, cancel_reason text DEFAULT '')
    RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $body$
    #variable_conflict use_variable
    DECLARE o record; v_reason text := trim(coalesce(cancel_reason, ''));
            v_status text; v_uid uuid; v_member boolean;
    BEGIN
      IF to_regprocedure('auth.uid()') IS NULL THEN RAISE EXCEPTION 'Sign in first'; END IF;
      EXECUTE 'SELECT auth.uid()' INTO v_uid;
      IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in first'; END IF;
      IF new_status NOT IN ('Ready', 'Completed', 'Cancelled') THEN RAISE EXCEPTION 'Not allowed'; END IF;
      SELECT * INTO o FROM public.orders AS ord WHERE ord.id = oid FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'Order not found'; END IF;
      IF to_regprocedure('public.is_restaurant_member(uuid)') IS NULL THEN
        RAISE EXCEPTION 'Order not found';
      END IF;
      EXECUTE 'SELECT public.is_restaurant_member($1)' INTO v_member USING o.restaurant_id;
      IF NOT coalesce(v_member, false) THEN RAISE EXCEPTION 'Order not found'; END IF;
      IF new_status = 'Cancelled' AND length(v_reason) < 3 THEN RAISE EXCEPTION 'Write a cancel reason'; END IF;
      UPDATE public.orders AS ord SET status = new_status,
        cancel_reason = CASE WHEN new_status = 'Cancelled' THEN left(v_reason, 300) ELSE ord.cancel_reason END,
        cancelled_at = CASE WHEN new_status = 'Cancelled' THEN now() ELSE ord.cancelled_at END
      WHERE ord.id = oid RETURNING ord.status INTO v_status;
      IF v_status IS DISTINCT FROM new_status THEN RAISE EXCEPTION 'Order status was not saved'; END IF;
      RETURN v_status;
    END $body$
  $create$;
  EXECUTE 'REVOKE ALL ON FUNCTION public.update_order_status(uuid, text, text) FROM PUBLIC';
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.update_order_status(uuid, text, text) FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.update_order_status(uuid, text, text) TO authenticated';
  END IF;

  EXECUTE 'DROP FUNCTION IF EXISTS public.waiter_update_order_status(text, uuid, text, text)';
  EXECUTE $create$
    CREATE FUNCTION public.waiter_update_order_status(session_hash text, oid uuid, new_status text, cancel_reason text DEFAULT '')
    RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $body$
    #variable_conflict use_variable
    DECLARE s record; o record; v_reason text := trim(coalesce(cancel_reason, '')); v_status text;
    BEGIN
      IF to_regprocedure('public.waiter_device_staff(text)') IS NULL THEN
        RAISE EXCEPTION 'Waiter session not available';
      END IF;
      EXECUTE 'SELECT * FROM public.waiter_device_staff($1)' INTO s USING session_hash;
      IF new_status NOT IN ('Ready', 'Completed', 'Cancelled') THEN RAISE EXCEPTION 'Not allowed'; END IF;
      SELECT * INTO o FROM public.orders AS ord WHERE ord.id = oid FOR UPDATE;
      IF NOT FOUND OR o.restaurant_id <> s.restaurant_id THEN RAISE EXCEPTION 'Order not found'; END IF;
      IF new_status = 'Cancelled' AND length(v_reason) < 3 THEN RAISE EXCEPTION 'Write a cancel reason'; END IF;
      UPDATE public.orders AS ord SET status = new_status,
        cancel_reason = CASE WHEN new_status = 'Cancelled' THEN left(v_reason, 300) ELSE ord.cancel_reason END,
        cancelled_at = CASE WHEN new_status = 'Cancelled' THEN now() ELSE ord.cancelled_at END
      WHERE ord.id = oid RETURNING ord.status INTO v_status;
      IF v_status IS DISTINCT FROM new_status THEN RAISE EXCEPTION 'Order status was not saved'; END IF;
      RETURN v_status;
    END $body$
  $create$;
  EXECUTE 'REVOKE ALL ON FUNCTION public.waiter_update_order_status(text, uuid, text, text) FROM PUBLIC';
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.waiter_update_order_status(text, uuid, text, text) TO anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.waiter_update_order_status(text, uuid, text, text) TO authenticated';
  END IF;
END $mig$;

-- 4) Public menu exposes shift_open so customers see Closed -------------
-- Created only when public.restaurants + every returned column exist
-- (optional columns were added in section 0 when the table exists).
DO $mig$
DECLARE v_cols integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_class
                 WHERE oid = to_regclass('public.restaurants') AND relkind IN ('r', 'p')) THEN
    RAISE NOTICE 'public.restaurants missing or not a table; skipping get_public_restaurant';
    RETURN;
  END IF;
  SELECT count(*) INTO v_cols FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'restaurants'
     AND column_name IN ('id', 'name', 'slug', 'currency', 'address', 'welcome_title',
                         'reward_days', 'review_url', 'opening_hours', 'phone',
                         'privacy_policy', 'terms', 'assistant_enabled',
                         'referral_minimum', 'referral_days', 'referral_max', 'language');
  IF v_cols < 17 THEN
    RAISE NOTICE 'public.restaurants missing menu columns (%/17); skipping get_public_restaurant', v_cols;
    RETURN;
  END IF;
  EXECUTE 'DROP FUNCTION IF EXISTS public.get_public_restaurant(text, uuid)';
  EXECUTE $create$
    CREATE FUNCTION public.get_public_restaurant(restaurant_slug text DEFAULT NULL, rid uuid DEFAULT NULL)
    RETURNS TABLE (id uuid, name text, slug text, currency text, address text, welcome_title text, reward_days integer, review_url text, opening_hours text, phone text, privacy_policy text, terms text, assistant_enabled boolean, referral_minimum numeric, referral_days integer, referral_max integer, language text, shift_open boolean)
    LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $body$
      SELECT r.id, r.name, r.slug, r.currency, r.address, r.welcome_title, r.reward_days, r.review_url, r.opening_hours, r.phone, r.privacy_policy, r.terms, r.assistant_enabled, r.referral_minimum, r.referral_days, r.referral_max, r.language,
             public.restaurant_shift_open(r.id)
      FROM public.restaurants r
      WHERE CASE WHEN restaurant_slug IS NOT NULL THEN r.slug = restaurant_slug ELSE rid IS NOT NULL AND r.id = rid END
      LIMIT 1;
    $body$
  $create$;
  EXECUTE 'REVOKE ALL ON FUNCTION public.get_public_restaurant(text, uuid) FROM PUBLIC';
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.get_public_restaurant(text, uuid) TO anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.get_public_restaurant(text, uuid) TO authenticated';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.get_public_restaurant(text, uuid) TO service_role';
  END IF;
END $mig$;

-- 5) Owner deletes own restaurant + all related data -------------------
-- Owner-only, exact cafe-name confirmation checked server-side. Deletes
-- every existing public BASE TABLE row carrying a uuid restaurant_id
-- (menus, orders, staff, shifts, customers, rewards, QR, campaigns,
-- logs, ...), menu images in storage, then the restaurant row.
-- Auth user accounts are NOT deleted. Optional tables that may not
-- exist at all (notifications / shift_assignments /
-- account_deletion_log / user_deletion_log) are only ever touched
-- through dynamic SQL after to_regclass + column checks.
DO $mig$
DECLARE v_cols integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_class
                 WHERE oid = to_regclass('public.restaurants') AND relkind IN ('r', 'p')) THEN
    RAISE NOTICE 'public.restaurants missing or not a table; skipping delete_restaurant';
    RETURN;
  END IF;
  SELECT count(*) INTO v_cols FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'restaurants'
     AND column_name IN ('id', 'owner_id', 'name');
  IF v_cols < 3 THEN
    RAISE NOTICE 'public.restaurants missing delete columns (%/3); skipping delete_restaurant', v_cols;
    RETURN;
  END IF;
  EXECUTE $create$
    CREATE OR REPLACE FUNCTION public.delete_restaurant(rid uuid, confirm_name text)
    RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $body$
    DECLARE r record; t text; pass integer; remaining bigint;
            v_uid uuid; blocked text[] := '{}';
    BEGIN
      IF to_regprocedure('auth.uid()') IS NULL THEN RAISE EXCEPTION 'Sign in first'; END IF;
      EXECUTE 'SELECT auth.uid()' INTO v_uid;
      IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in first'; END IF;
      SELECT * INTO r FROM public.restaurants WHERE id = rid FOR UPDATE;
      IF NOT FOUND OR r.owner_id <> v_uid THEN RAISE EXCEPTION 'Only the cafe owner can delete this cafe'; END IF;
      IF trim(coalesce(confirm_name, '')) <> r.name THEN
        RAISE EXCEPTION 'Type the cafe name exactly to delete it';
      END IF;
      -- Menu images for this cafe (guarded: storage schema optional,
      -- and only when the columns/function used actually exist).
      BEGIN
        IF to_regclass('storage.objects') IS NOT NULL
           AND to_regprocedure('storage.foldername(text)') IS NOT NULL
           AND EXISTS (SELECT 1 FROM information_schema.columns
                       WHERE table_schema = 'storage' AND table_name = 'objects'
                         AND column_name IN ('bucket_id', 'name')
                       GROUP BY table_name HAVING count(*) = 2) THEN
          EXECUTE 'DELETE FROM storage.objects
                    WHERE bucket_id = ''menu-images''
                      AND (storage.foldername(name))[1] = $1' USING rid::text;
        END IF;
      EXCEPTION WHEN undefined_table OR undefined_column OR undefined_function THEN
        NULL; -- images are best-effort; cafe data deletion continues
      END;
      -- Platform alerts survive cafe deletion: unlink, keep the record.
      BEGIN
        IF to_regclass('public.admin_notifications') IS NOT NULL
           AND EXISTS (SELECT 1 FROM information_schema.columns
                       WHERE table_schema = 'public' AND table_name = 'admin_notifications'
                         AND column_name = 'restaurant_id' AND data_type = 'uuid') THEN
          EXECUTE 'UPDATE public.admin_notifications SET restaurant_id = NULL
                    WHERE restaurant_id = $1' USING rid;
        END IF;
      EXCEPTION WHEN undefined_table OR undefined_column THEN
        NULL;
      END;
      -- Optional tables that do not exist on the live DB today
      -- (notifications / shift_assignments / account_deletion_log /
      -- user_deletion_log): delete this cafe's rows only when the
      -- table AND a usable uuid restaurant link column actually exist.
      -- Never referenced statically, so a missing table cannot fail.
      FOREACH t IN ARRAY ARRAY['notifications','shift_assignments','account_deletion_log','user_deletion_log'] LOOP
        IF to_regclass('public.' || t) IS NOT NULL THEN
          BEGIN
            IF EXISTS (SELECT 1 FROM information_schema.columns
                       WHERE table_schema = 'public' AND table_name = t
                         AND column_name = 'restaurant_id' AND data_type = 'uuid') THEN
              EXECUTE format('DELETE FROM public.%I WHERE restaurant_id = $1', t) USING rid;
            ELSIF t = 'shift_assignments'
              AND to_regclass('public.shifts') IS NOT NULL
              AND EXISTS (SELECT 1 FROM information_schema.columns
                          WHERE table_schema = 'public' AND table_name = t
                            AND column_name = 'shift_id' AND data_type = 'uuid')
              AND EXISTS (SELECT 1 FROM information_schema.columns
                          WHERE table_schema = 'public' AND table_name = 'shifts'
                            AND column_name IN ('id', 'restaurant_id')
                          GROUP BY table_name HAVING count(*) = 2) THEN
              EXECUTE 'DELETE FROM public.shift_assignments WHERE shift_id IN
                         (SELECT id FROM public.shifts WHERE restaurant_id = $1)' USING rid;
            END IF;
          EXCEPTION WHEN undefined_table OR undefined_column THEN
            NULL; -- table vanished / shape differs: nothing to delete
          END;
        END IF;
      END LOOP;
      -- Repeated passes so FK order never leaves orphans. Only tables
      -- that exist right now (information_schema BASE TABLEs with a
      -- uuid restaurant_id) are touched, always via dynamic SQL. A
      -- table blocked by a trigger/policy referencing a missing table
      -- (e.g. user_deletion_log) is named in the final error instead
      -- of aborting every other table's deletion.
      FOR pass IN 1..12 LOOP
        remaining := 0;
        blocked := '{}';
        FOR t IN
          SELECT c.table_name FROM information_schema.columns c
          JOIN information_schema.tables tb
            ON tb.table_schema = c.table_schema AND tb.table_name = c.table_name
           AND tb.table_type = 'BASE TABLE'
          WHERE c.table_schema = 'public' AND c.column_name = 'restaurant_id'
            AND c.data_type = 'uuid'
            AND c.table_name NOT IN ('restaurants', 'admin_notifications')
        LOOP
          BEGIN
            EXECUTE format('DELETE FROM public.%I WHERE restaurant_id = $1', t) USING rid;
          EXCEPTION
            WHEN foreign_key_violation THEN
              remaining := remaining + 1;
            WHEN undefined_table OR undefined_column OR undefined_function THEN
              remaining := remaining + 1;
              blocked := blocked || t;
          END;
        END LOOP;
        EXIT WHEN remaining = 0;
      END LOOP;
      IF remaining > 0 THEN
        RAISE EXCEPTION 'Cafe data could not be fully deleted (blocked tables: %)',
          coalesce(array_to_string(blocked, ', '), 'foreign keys');
      END IF;
      DELETE FROM public.restaurants WHERE id = rid;
      RETURN true;
    END $body$
  $create$;
  EXECUTE 'REVOKE ALL ON FUNCTION public.delete_restaurant(uuid, text) FROM PUBLIC';
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.delete_restaurant(uuid, text) FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.delete_restaurant(uuid, text) TO authenticated';
  END IF;
END $mig$;
