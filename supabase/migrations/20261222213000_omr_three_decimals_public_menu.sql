-- Oman (OMR), Kuwait (KWD) and Bahrain (BHD) price to 3 decimals.
-- Widen money columns from numeric(10,2) so 1.500 is stored exactly.
ALTER TABLE public.menu_products ALTER COLUMN price TYPE numeric(12,3);
ALTER TABLE public.orders ALTER COLUMN total TYPE numeric(12,3);
ALTER TABLE public.orders ALTER COLUMN subtotal TYPE numeric(12,3);
ALTER TABLE public.orders ALTER COLUMN discount TYPE numeric(12,3);
ALTER TABLE public.restaurants ALTER COLUMN referral_minimum TYPE numeric(12,3);
ALTER TABLE public.rewards ALTER COLUMN offer_value TYPE numeric(12,3);

-- Only supported currencies (app validates the same list).
ALTER TABLE public.restaurants
  ADD CONSTRAINT restaurants_currency_supported
  CHECK (currency IN ('OMR','AED','SAR','QAR','KWD','BHD','USD','EUR','GBP'));

-- Public/customer reads: available menu items only.
-- Owners still see everything through the existing menu_owner policy.
DROP POLICY IF EXISTS menu_public ON public.menu_products;
CREATE POLICY menu_public_available ON public.menu_products
  FOR SELECT TO anon, authenticated
  USING (available);

-- Percentage rewards must also round to 3 decimals, not 2.
CREATE OR REPLACE FUNCTION public.apply_order_reward(oid uuid, reward_code text)
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE o public.orders; w public.rewards; d numeric := 0;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = oid FOR UPDATE;
  IF NOT FOUND OR o.status IN ('Completed','Cancelled') OR o.reward_id IS NOT NULL
     OR NOT EXISTS (SELECT 1 FROM public.restaurants WHERE id = o.restaurant_id AND owner_id = auth.uid())
  THEN RAISE EXCEPTION 'Order cannot receive a reward'; END IF;
  SELECT * INTO w FROM public.rewards
    WHERE code = upper(trim(reward_code)) AND restaurant_id = o.restaurant_id AND user_id = o.user_id
      AND redeemed_at IS NULL AND expires_at > now() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Reward unavailable, expired or already redeemed'; END IF;
  IF w.offer_type = 'percentage' THEN d := round(o.subtotal * least(w.offer_value, 100) / 100, 3);
  ELSIF w.offer_type = 'fixed' THEN d := least(w.offer_value, o.subtotal);
  ELSE
    SELECT coalesce(min((i->>'price')::numeric), 0) INTO d
      FROM jsonb_array_elements(o.items) i WHERE (i->>'id')::uuid = w.product_id;
    IF d = 0 THEN RAISE EXCEPTION 'Add the rewarded product to this order first'; END IF;
  END IF;
  UPDATE public.rewards SET redeemed_at = now(), redeemed_order_id = o.id WHERE id = w.id;
  UPDATE public.orders SET reward_id = w.id, discount = d, total = subtotal - d WHERE id = o.id;
  RETURN o.subtotal - d;
END $$;
REVOKE ALL ON FUNCTION public.apply_order_reward(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_order_reward(uuid, text) TO authenticated, service_role;
