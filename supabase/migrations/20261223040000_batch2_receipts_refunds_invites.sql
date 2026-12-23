-- StampFlow Batch 2: receipts archive, direct refunds, closed-shift
-- reports and waiter invite links.
--
-- Refunds: any cafe member (owner or waiter) may refund a completed
-- order directly, no owner approval. A reason is required. Cash refunds
-- are linked to the actor's open shift so close_shift subtracts them
-- from expected drawer cash; the owner sees every refund + reason.
--
-- Invite links: only a SHA-256 hash of the token is stored. The plain
-- token is generated in the server function, shown to the owner once,
-- and never persisted. Redeeming joins the waiter to that one cafe only.

CREATE TABLE public.refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  -- Actor's open shift at refund time (cash drawer adjustment target).
  shift_id uuid REFERENCES public.shifts(id) ON DELETE SET NULL,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  amount numeric(12,3) NOT NULL CHECK (amount > 0),
  payment_method text NOT NULL CHECK (payment_method IN ('cash','card')),
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 3 AND 500),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX refunds_order_idx ON public.refunds(order_id);
CREATE INDEX refunds_restaurant_idx ON public.refunds(restaurant_id, created_at DESC);
CREATE INDEX refunds_shift_idx ON public.refunds(shift_id);

CREATE TABLE public.staff_invite_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  -- SHA-256 hex of the invite token. The token itself is never stored.
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  role text NOT NULL DEFAULT 'waiter' CHECK (role IN ('waiter')),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL,
  max_uses integer NOT NULL DEFAULT 1 CHECK (max_uses BETWEEN 1 AND 50),
  use_count integer NOT NULL DEFAULT 0 CHECK (use_count >= 0 AND use_count <= max_uses),
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX staff_invite_links_restaurant_idx
  ON public.staff_invite_links(restaurant_id, created_at DESC);

-- Explicit grants: reads only through RLS below; all writes go through
-- the SECURITY DEFINER RPCs. No anon access at all.
REVOKE ALL ON public.refunds, public.staff_invite_links FROM PUBLIC, anon;
GRANT SELECT ON public.refunds TO authenticated;
GRANT SELECT ON public.staff_invite_links TO authenticated;
GRANT ALL ON public.refunds, public.staff_invite_links TO service_role;
ALTER TABLE public.refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_invite_links ENABLE ROW LEVEL SECURITY;

-- Refunds: cafe members read (receipt remaining balance + reports).
-- The app shows waiters only their own shift reports; the owner sees all.
CREATE POLICY refunds_member_read ON public.refunds FOR SELECT TO authenticated
  USING (public.is_restaurant_member(restaurant_id));

-- Invite links: owner of that cafe only (hashes are useless to waiters,
-- and other cafes' links must never be visible).
CREATE POLICY invite_links_owner_read ON public.staff_invite_links FOR SELECT TO authenticated
  USING (public.is_restaurant_owner(restaurant_id));

-- Refund a completed order (full or partial, up to the remaining
-- refundable amount). Member only, reason required, no owner approval.
CREATE OR REPLACE FUNCTION public.refund_order(
  oid uuid, refund_amount numeric, refund_reason text, refund_payment text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o public.orders;
  already numeric;
  actor_shift uuid;
  new_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  -- Lock the order so two partial refunds cannot both pass the cap.
  SELECT * INTO o FROM public.orders WHERE id = oid FOR UPDATE;
  IF NOT FOUND OR NOT public.is_restaurant_member(o.restaurant_id) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF o.status <> 'Completed' THEN
    RAISE EXCEPTION 'Only completed sales can be refunded';
  END IF;
  IF refund_payment IS NULL OR refund_payment NOT IN ('cash','card') THEN
    RAISE EXCEPTION 'Choose cash or card';
  END IF;
  IF refund_reason IS NULL OR length(trim(refund_reason)) NOT BETWEEN 3 AND 500 THEN
    RAISE EXCEPTION 'Write a refund reason (3-500 characters)';
  END IF;
  IF refund_amount IS NULL OR refund_amount <= 0
     OR refund_amount <> round(refund_amount, 3) THEN
    RAISE EXCEPTION 'Invalid refund amount';
  END IF;
  SELECT coalesce(sum(amount), 0) INTO already
    FROM public.refunds WHERE order_id = oid;
  IF refund_amount > o.total - already THEN
    RAISE EXCEPTION 'Refund is more than the remaining %', (o.total - already);
  END IF;
  -- Link the actor's open shift in this cafe. Cash leaves that drawer,
  -- so a cash refund needs an open shift to adjust at close.
  SELECT id INTO actor_shift FROM public.shifts
   WHERE restaurant_id = o.restaurant_id AND user_id = auth.uid() AND status = 'open';
  IF refund_payment = 'cash' AND actor_shift IS NULL THEN
    RAISE EXCEPTION 'Open your shift first to refund cash';
  END IF;
  INSERT INTO public.refunds(restaurant_id, order_id, shift_id, created_by,
                             amount, payment_method, reason)
  VALUES (o.restaurant_id, oid, actor_shift, auth.uid(),
          refund_amount, refund_payment, trim(refund_reason))
  RETURNING id INTO new_id;
  RETURN new_id;
END $$;
REVOKE ALL ON FUNCTION public.refund_order(uuid, numeric, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.refund_order(uuid, numeric, text, text) TO authenticated;

-- Close a shift: expected cash now also subtracts cash refunds paid
-- out of this shift's drawer (opening + cash sales - cash refunds).
CREATE OR REPLACE FUNCTION public.close_shift(sid uuid, closing numeric, shift_notes text DEFAULT '')
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.shifts; cnt integer; cash_total numeric; cash_refunds numeric;
BEGIN
  SELECT * INTO s FROM public.shifts WHERE id = sid FOR UPDATE;
  IF NOT FOUND OR s.status <> 'open' THEN RAISE EXCEPTION 'Shift is not open'; END IF;
  IF s.user_id <> auth.uid() AND NOT public.is_restaurant_owner(s.restaurant_id) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF closing IS NULL OR closing < 0 OR closing > 1000000 THEN RAISE EXCEPTION 'Invalid closing cash'; END IF;
  SELECT count(*), coalesce(sum(total) FILTER (WHERE payment_method = 'cash'), 0)
    INTO cnt, cash_total
    FROM public.orders
   WHERE shift_id = sid AND status = 'Completed';
  SELECT coalesce(sum(amount), 0) INTO cash_refunds
    FROM public.refunds
   WHERE shift_id = sid AND payment_method = 'cash';
  UPDATE public.shifts
     SET status = 'closed', closed_at = now(), closing_cash = closing,
         order_count = cnt,
         expected_total = s.opening_cash + cash_total - cash_refunds,
         notes = left(coalesce(shift_notes, ''), 1000)
   WHERE id = sid;
END $$;
REVOKE ALL ON FUNCTION public.close_shift(uuid, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.close_shift(uuid, numeric, text) TO authenticated;

-- Create an invite link. Owner only. The caller passes only the
-- SHA-256 hash of a freshly generated token; the plain token is
-- returned to the owner by the server function and never stored.
CREATE OR REPLACE FUNCTION public.create_staff_invite_link(
  rid uuid, invite_token_hash text, valid_days integer DEFAULT 7, invite_max_uses integer DEFAULT 1
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE new_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_restaurant_owner(rid) THEN
    RAISE EXCEPTION 'Only the owner can create invite links';
  END IF;
  IF invite_token_hash IS NULL OR invite_token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid invite token';
  END IF;
  IF valid_days IS NULL OR valid_days NOT BETWEEN 1 AND 30 THEN
    RAISE EXCEPTION 'Invite link must expire in 1-30 days';
  END IF;
  IF invite_max_uses IS NULL OR invite_max_uses NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'Invite link uses must be 1-50';
  END IF;
  INSERT INTO public.staff_invite_links(restaurant_id, token_hash, created_by,
                                        expires_at, max_uses)
  VALUES (rid, invite_token_hash, auth.uid(),
          now() + make_interval(days => valid_days), invite_max_uses)
  RETURNING id INTO new_id;
  RETURN new_id;
END $$;
REVOKE ALL ON FUNCTION public.create_staff_invite_link(uuid, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_staff_invite_link(uuid, text, integer, integer) TO authenticated;

-- Revoke an invite link. Owner of that cafe only.
CREATE OR REPLACE FUNCTION public.revoke_staff_invite_link(link_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE link public.staff_invite_links;
BEGIN
  SELECT * INTO link FROM public.staff_invite_links WHERE id = link_id FOR UPDATE;
  IF NOT FOUND OR NOT public.is_restaurant_owner(link.restaurant_id) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  UPDATE public.staff_invite_links
     SET revoked_at = coalesce(revoked_at, now())
   WHERE id = link_id;
END $$;
REVOKE ALL ON FUNCTION public.revoke_staff_invite_link(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_staff_invite_link(uuid) TO authenticated;

-- Redeem an invite link (signed-in user). Joins the waiter to that one
-- cafe only. Already a member: returns the cafe without consuming a use.
CREATE OR REPLACE FUNCTION public.redeem_staff_invite_link(invite_token_hash text)
RETURNS TABLE(restaurant_id uuid, restaurant_name text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  link public.staff_invite_links;
  user_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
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
  IF public.is_restaurant_owner(link.restaurant_id) THEN
    RAISE EXCEPTION 'You already own this cafe';
  END IF;
  SELECT * INTO existing FROM public.restaurant_staff s
   WHERE s.restaurant_id = link.restaurant_id
     AND (s.user_id = auth.uid() OR s.email = user_email)
   LIMIT 1;
  IF FOUND THEN
    IF existing.user_id IS NOT NULL AND existing.user_id <> auth.uid() THEN
      RAISE EXCEPTION 'This email is already a waiter here. Ask the owner for help.';
    END IF;
    UPDATE public.restaurant_staff
       SET user_id = auth.uid(), updated_at = now()
     WHERE id = existing.id;
    RETURN QUERY SELECT r.id, r.name FROM public.restaurants r WHERE r.id = link.restaurant_id;
    RETURN;
  END IF;
  IF link.revoked_at IS NOT NULL THEN RAISE EXCEPTION 'This invite link was revoked. Ask the owner for a new link.'; END IF;
  IF link.expires_at <= now() THEN RAISE EXCEPTION 'This invite link expired. Ask the owner for a new link.'; END IF;
  IF link.use_count >= link.max_uses THEN RAISE EXCEPTION 'This invite link was already used. Ask the owner for a new link.'; END IF;
  INSERT INTO public.restaurant_staff(restaurant_id, email, user_id, role, invited_by)
  VALUES (link.restaurant_id, user_email, auth.uid(), 'waiter', link.created_by);
  UPDATE public.staff_invite_links
     SET use_count = use_count + 1, last_used_at = now()
   WHERE id = link.id;
  RETURN QUERY SELECT r.id, r.name FROM public.restaurants r WHERE r.id = link.restaurant_id;
END $$;
REVOKE ALL ON FUNCTION public.redeem_staff_invite_link(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.redeem_staff_invite_link(text) TO authenticated;
