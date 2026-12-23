-- StampFlow fixes (Djidro, 2026-12-23):
-- 1. Menu items cannot be saved without a price: price must be > 0.
-- 2. Waiter invite links expire in 20 minutes, work for ONE waiter only,
--    and are dead after that waiter joins (or after 20 minutes). The owner
--    already has the cafe account; the waiter only signs in with their own
--    email and joins that one cafe. A dead link reveals nothing.

-- ------------------------------------------------------------ menu price
-- Items already saved with no/zero price are hidden from customers until
-- the owner edits them and sets a real price. Nothing is deleted.
UPDATE public.menu_products SET available = false WHERE price <= 0;

CREATE OR REPLACE FUNCTION public.guard_menu_price()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.price IS NULL OR NEW.price <= 0 THEN
    RAISE EXCEPTION 'Enter a price greater than 0. Menu items cannot be saved without a price.';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_menu_price() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS menu_products_price_required ON public.menu_products;
-- Fires on insert and whenever price is written; an availability-only
-- toggle on a legacy zero-price row still works, but it can never be
-- re-saved (or made orderable at a zero price) without a real price.
CREATE TRIGGER menu_products_price_required
  BEFORE INSERT OR UPDATE OF price ON public.menu_products
  FOR EACH ROW EXECUTE FUNCTION public.guard_menu_price();

-- ------------------------------------------------------- invite: 20 min
-- Existing links were created for days / many waiters. Bring them under
-- the new rule now: already-used links die immediately; unused links keep
-- at most the first 20 minutes of their life and one use.
UPDATE public.staff_invite_links
   SET revoked_at = coalesce(revoked_at, now())
 WHERE revoked_at IS NULL AND use_count >= 1;
UPDATE public.staff_invite_links
   SET max_uses = 1,
       expires_at = least(expires_at, created_at + interval '20 minutes')
 WHERE revoked_at IS NULL AND use_count = 0;

-- Replace the days-based creator with a minutes-based one, hard-capped at
-- 20 minutes and a single use no matter what the client asks for.
DROP FUNCTION IF EXISTS public.create_staff_invite_link(uuid, text, integer, integer);
CREATE OR REPLACE FUNCTION public.create_staff_invite_link(
  rid uuid, invite_token_hash text,
  valid_minutes integer DEFAULT 20, invite_max_uses integer DEFAULT 1
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE new_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_restaurant_owner(rid) THEN
    RAISE EXCEPTION 'Only the owner can create invite links';
  END IF;
  IF invite_token_hash IS NULL OR invite_token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid invite token';
  END IF;
  IF valid_minutes IS NULL OR valid_minutes NOT BETWEEN 1 AND 20 THEN
    RAISE EXCEPTION 'Invite link must expire in 20 minutes or less';
  END IF;
  IF invite_max_uses IS NULL OR invite_max_uses <> 1 THEN
    RAISE EXCEPTION 'Invite link is for one waiter only';
  END IF;
  INSERT INTO public.staff_invite_links(restaurant_id, token_hash, created_by,
                                        expires_at, max_uses)
  VALUES (rid, invite_token_hash, auth.uid(),
          now() + make_interval(mins => valid_minutes), 1)
  RETURNING id INTO new_id;
  RETURN new_id;
END $$;
REVOKE ALL ON FUNCTION public.create_staff_invite_link(uuid, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_staff_invite_link(uuid, text, integer, integer) TO authenticated;

-- Redeem: link state is checked FIRST (revoked / expired / already used
-- all fail the same way and reveal nothing), and every successful join
-- consumes the link's single use and revokes it, so the same link can
-- never be opened again to see or join anything -- not even by the waiter
-- who just joined, and not by an already-added waiter claiming by email.
CREATE OR REPLACE FUNCTION public.redeem_staff_invite_link(invite_token_hash text)
RETURNS TABLE(restaurant_id uuid, restaurant_name text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  link public.staff_invite_links;
  user_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  email_confirmed boolean;
  existing public.restaurant_staff;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in first, then open the invite link again'; END IF;
  IF user_email = '' THEN RAISE EXCEPTION 'Your account has no email'; END IF;
  IF invite_token_hash IS NULL OR invite_token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'This invite link is not valid';
  END IF;
  SELECT * INTO link FROM public.staff_invite_links
   WHERE token_hash = invite_token_hash FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This invite link is not valid'; END IF;
  IF link.revoked_at IS NOT NULL OR link.use_count >= 1 THEN
    RAISE EXCEPTION 'This invite link was already used. Ask the owner for a new link.';
  END IF;
  IF link.expires_at <= now() THEN
    RAISE EXCEPTION 'This invite link expired. Ask the owner for a new link.';
  END IF;
  IF public.is_restaurant_owner(link.restaurant_id) THEN
    RAISE EXCEPTION 'You already own this cafe';
  END IF;
  SELECT EXISTS (SELECT 1 FROM auth.users u
                  WHERE u.id = auth.uid() AND u.email_confirmed_at IS NOT NULL
                    AND lower(u.email) = user_email)
    INTO email_confirmed;
  SELECT * INTO existing FROM public.restaurant_staff s
   WHERE s.restaurant_id = link.restaurant_id
     AND (s.user_id = auth.uid() OR s.email = user_email)
   LIMIT 1;
  IF FOUND AND existing.user_id IS NOT NULL AND existing.user_id <> auth.uid() THEN
    RAISE EXCEPTION 'This email is already a waiter here. Ask the owner for help.';
  END IF;
  IF FOUND AND existing.user_id IS NULL THEN
    IF NOT email_confirmed THEN
      RAISE EXCEPTION 'Confirm your email first, then open the invite link again.';
    END IF;
    UPDATE public.restaurant_staff
       SET user_id = auth.uid(), updated_at = now()
     WHERE id = existing.id;
  ELSIF NOT FOUND THEN
    INSERT INTO public.restaurant_staff(restaurant_id, email, user_id, role, invited_by)
    VALUES (link.restaurant_id, user_email, auth.uid(), 'waiter', link.created_by);
  END IF;
  -- Single use: consume and kill the link in the same transaction.
  UPDATE public.staff_invite_links
     SET use_count = 1, last_used_at = now(), revoked_at = now()
   WHERE id = link.id;
  RETURN QUERY SELECT r.id, r.name FROM public.restaurants r WHERE r.id = link.restaurant_id;
END $$;
REVOKE ALL ON FUNCTION public.redeem_staff_invite_link(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.redeem_staff_invite_link(text) TO authenticated;
